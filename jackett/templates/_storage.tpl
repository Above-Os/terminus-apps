{{- define "jackett.prepareStorage" -}}
# The platform creates empty subPath directories before this container starts.
import fcntl, filecmp, os, shutil, stat, sys
from pathlib import Path

os.umask(0o077)
root = Path("/new-data")
work = root / ".jackett-uid1000-v2"
marker = root / ".migration_from_appcache_done"
lock = os.open(root, os.O_RDONLY | os.O_DIRECTORY)
fcntl.flock(lock, fcntl.LOCK_EX)

def check(ok, message):
    if not ok:
        sys.exit("[storage] " + message + ". Original data retained; contact support before retrying.")

def directory(path):
    check(not path.is_symlink() and path.is_dir(), "Expected a directory: " + path.name)
    return any(path.iterdir())

def inspect(folder):
    size, writable = 0, True
    for path in folder.iterdir():
        meta = path.lstat()
        if stat.S_ISDIR(meta.st_mode):
            child_size, child_ok = inspect(path)
            writable &= child_ok
            size += child_size + 4096
        else:
            check(stat.S_ISREG(meta.st_mode), "Unsupported link or special file in " + folder.name)
            size += meta.st_size + 4096
        writable &= os.access(path, os.W_OK)
    return size, writable

def stage(src, dst):
    dst.mkdir(mode=0o700)
    for item in src.iterdir():
        target = dst / item.name
        mode = item.lstat().st_mode
        if stat.S_ISDIR(mode):
            stage(item, target)
        else:
            check(stat.S_ISREG(mode), "Unexpected entry in " + src.name)
            shutil.copyfile(item, target, follow_symlinks=False)
            check(not target.is_symlink() and filecmp.cmp(item, target, shallow=False),
                  "Could not verify copy in " + src.name)
            target.chmod(0o700 if mode & 0o111 else 0o600)

def same_tree(left, right):
    # Both trees have passed inspect(). Compare bytes even for same-size edits.
    if set(os.listdir(left)) != set(os.listdir(right)):
        return False
    for item in left.iterdir():
        other = right / item.name
        if item.is_dir() != other.is_dir():
            return False
        if item.is_dir():
            if not same_tree(item, other):
                return False
        elif not filecmp.cmp(item, other, shallow=False):
            return False
    return True

work.mkdir(mode=0o700, exist_ok=True)
meta = work.lstat()
check(stat.S_ISDIR(meta.st_mode) and meta.st_uid == os.getuid() and not meta.st_mode & 0o077,
      "Unsafe migration directory")
if (work / "done").is_file():
    sys.exit(0)

# Older charts sometimes marked empty, platform-created directories as populated.
check(not os.path.lexists(marker) or stat.S_ISREG(marker.lstat().st_mode), "Unexpected migration marker")
previous = marker.read_text() if marker.exists() else ""
legacy = not previous or previous.startswith("skipped existing dest")
cache = Path("/old-data")
for name in ['config', 'blackhole']:
    dest = root / name
    ready, saved = work / (name + ".ready"), work / (name + ".original")
    temp = work / (name + ".partial")
    populated = directory(dest) if os.path.lexists(dest) else False
    pending = os.path.lexists(ready)
    old = cache / name
    imported = work / (name + ".import")
    has_cache = legacy and os.path.lexists(old) and directory(old)
    if os.path.lexists(saved):
        check(directory(saved), "Empty original for " + name)
        if not pending:
            check(populated, "Incomplete restore for " + name)
            continue
        # The source was renamed before the crash. Never replace a new live tree.
        check(not has_cache, "Conflicting Cache for " + name)
        check(not populated and directory(ready), "Conflicting restore for " + name)
        inspect(saved)
        check(inspect(ready)[1] and same_tree(saved, ready), "Staged copy differs from original for " + name)
    else:
        source = dest
        if has_cache:
            if populated:
                # A previous directory in the same migration may already be live.
                check(not pending and imported.is_file(), "Both Cache and Data contain " + name)
                inspect(old)
                inspect(dest)
                check(same_tree(old, dest), "Cache changed after import for " + name)
            else:
                source = old
        if source == dest and not populated:
            check(not pending, "Missing source for " + name)
            continue
        size, writable = inspect(source)
        if pending:
            # Rollback may have changed the source after the previous copy.
            check(directory(ready), "Invalid staged copy for " + name)
            shutil.rmtree(ready)
        if source == dest and writable:
            continue
        check(not temp.is_symlink(), "Invalid staging directory")
        if temp.exists():
            shutil.rmtree(temp)
        check(shutil.disk_usage(work).free >= size + max(size // 10, 64 << 20),
              "Not enough space for " + name)
        print("[storage] staging", name, flush=True)
        try:
            stage(source, temp)
            check(inspect(temp) == (size, True), "Incomplete copy for " + name)
            temp.rename(ready)
        except BaseException:
            shutil.rmtree(temp, ignore_errors=True)
            raise
    check(directory(ready), "Empty staged copy")
    if populated:
        check(not os.path.lexists(saved), "Conflicting destination for " + name)
        dest.rename(saved)
    elif not os.path.lexists(saved):
        imported.touch(exist_ok=True)
    ready.replace(dest)
    print("[storage] published", name, flush=True)
(work / "complete").unlink(missing_ok=True)
with (work / "complete").open("x") as out:
    out.write("migrated to appData as UID 1000\n")
(work / "complete").replace(marker)
(work / "done").touch(exist_ok=False)
{{- end -}}
