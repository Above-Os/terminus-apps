"""Migrate standard legacy media without chown or access to shared libraries."""
import ctypes
import hashlib
import os
from pathlib import Path
import shutil
import stat
import tempfile

root = Path("/private")
data = root / "data"
books = {".cbz", ".cbr", ".zip", ".rar", ".epub", ".pdf"}


def inspect(path):
    info = path.lstat()
    if stat.S_ISREG(info.st_mode):
        if info.st_nlink != 1:
            raise RuntimeError("Hard-linked file in legacy media")
    elif not stat.S_ISDIR(info.st_mode) or info.st_dev != device:
        raise RuntimeError("Unsupported link, mount or special file in legacy media")
    return info


def inventory():
    result = {}
    def visit(path):
        info = inspect(path)
        result[path] = (info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns)
        if stat.S_ISDIR(info.st_mode):
            for entry in path.iterdir():
                visit(entry)
    visit(data)
    return result


def needs_copy(path):
    info = path.lstat()
    return (info.st_uid == 0 and info.st_gid == 0 and
            (info.st_mode == (stat.S_IFDIR | 0o755) or
             info.st_mode == (stat.S_IFREG | 0o644) and path.suffix.lower() in books))


def digest(path):
    with open(path, "rb") as src:
        return hashlib.file_digest(src, "sha256").digest()


def copy_file(src, dst):
    inspect(Path(src))
    shutil.copyfile(src, dst)
    if digest(src) != digest(dst):
        raise RuntimeError("Media verification failed")
    shutil.copystat(src, dst)


# Avoid changing permissions of unrelated files or following links.
# A normal UID 1000 library does not need copying.
device = root.stat().st_dev
if not data.exists() and not data.is_symlink():
    data.mkdir()
if data.is_symlink() or not data.is_dir():
    raise RuntimeError("Invalid private media directory")
def abort(error):
    raise error
if not any(needs_copy(Path(folder) / name)
           for folder, dirs, files in os.walk(data, onerror=abort)
           for name in dirs + files):
    print("No legacy media migration needed")
    raise SystemExit(0)

before = inventory()
for path in before:
    if path.stat().st_uid != os.getuid() and not needs_copy(path):
        raise RuntimeError("Unexpected owner or mode in legacy media")
required = sum(item[1] + 4096 for item in before.values())
if shutil.disk_usage(root).free < required:
    raise RuntimeError("Not enough free space for a verified copy of private media")
exchange = ctypes.CDLL(None, use_errno=True).renameat2
exchange.argtypes = (ctypes.c_int, ctypes.c_char_p, ctypes.c_int, ctypes.c_char_p, ctypes.c_uint)
work = Path(tempfile.mkdtemp(prefix=".komga-media-", dir=root))
try:
    shutil.copytree(data, work / "data", copy_function=copy_file)
    if inventory() != before:
        raise RuntimeError("Private media changed while copying")
except Exception:
    shutil.rmtree(work)
    raise

# Linux RENAME_EXCHANGE switches both directories in one operation.
# Never delete the previous library, including after a crash or rollback.
if exchange(-100, os.fsencode(data), -100, os.fsencode(work / "data"), 2):
    error = ctypes.get_errno()
    shutil.rmtree(work)
    raise OSError(error, os.strerror(error))
print("Verified media migrated. Original retained in", work.name)
