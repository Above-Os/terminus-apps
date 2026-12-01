"""Replace legacy root-owned entries before LangBot opens its data volumes."""
import os
import shutil
import stat
import uuid
from pathlib import Path

BACKUP = ".root-owned-backup"


def remove_copy(path):
    if path.is_dir() and not path.is_symlink():
        shutil.rmtree(path)
    else:
        path.unlink(missing_ok=True)


def copy_entry(source, dest):
    mode = source.lstat().st_mode
    if stat.S_ISLNK(mode):
        dest.symlink_to(os.readlink(source))
    elif stat.S_ISDIR(mode):
        dest.mkdir(mode=0o700)
        for child in source.iterdir():
            copy_entry(child, dest / child.name)
        dest.chmod(stat.S_IMODE(mode) & 0o777 | 0o700)
    elif stat.S_ISREG(mode):
        shutil.copy2(source, dest)
        dest.chmod(stat.S_IMODE(mode) & 0o777 | 0o600)
    else:
        raise ValueError(f"Unsupported entry: {source}")


def migrate(root):
    # The journal and staged copy live on the same filesystem as the data.
    work = root / ".langbot-ownership-v1"
    work.mkdir(mode=0o700, exist_ok=True)
    if work.is_symlink() or work.stat().st_uid != os.getuid():
        raise RuntimeError(f"Unexpected migration directory: {work}")
    record, staged = work / "target", work / "copy"

    def recover():
        if not record.exists():
            return
        relative, backup_name = os.fsdecode(record.read_bytes()).split("\0")
        target = root / relative
        if (not target.is_relative_to(root) or ".." in Path(relative).parts
                or target.parent.resolve() != target.parent
                or backup_name != Path(backup_name).name
                or not backup_name.startswith(target.name + BACKUP)):
            raise ValueError(f"Invalid migration record: {record}")
        backup = target.with_name(backup_name)
        if not os.path.lexists(target):
            # Only a completed copy can reach this state. The original is at backup.
            if not backup.is_dir() or not staged.is_dir():
                raise RuntimeError(f"Incomplete migration of {target}; original expected at {backup}")
            staged.rename(target)
        else:
            # Interrupted while copying, or the new copy was already published.
            remove_copy(staged)
        record.unlink()

    def visit(path):
        if path.is_symlink():
            return
        if path.stat().st_uid == os.getuid():
            if path.is_dir():
                scan(path)
            return
        backup = path.with_name(path.name + BACKUP)
        if os.path.lexists(backup):
            backup = path.with_name(backup.name + "." + uuid.uuid4().hex)
        pending = work / "pending"
        pending.write_bytes(os.fsencode(path.relative_to(root)) + b"\0" + os.fsencode(backup.name))
        pending.replace(record)
        try:
            copy_entry(path, staged)
            if path.is_dir():
                path.rename(backup)
            staged.replace(path)
            record.unlink()
        except OSError as exc:
            raise RuntimeError(f"Failed to migrate {path}: {exc}") from exc

    def scan(directory):
        for child in list(directory.iterdir()):
            if child != work and BACKUP not in child.name:
                visit(child)

    recover()
    scan(root)
    (work / "pending").unlink(missing_ok=True)
    work.rmdir()


if __name__ == "__main__":
    for volume in (Path("/app/data"), Path("/app/plugins")):
        migrate(volume)
    Path("/app/data/.cache/uv").mkdir(parents=True, exist_ok=True)
