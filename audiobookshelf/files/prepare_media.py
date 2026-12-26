"""Repair only catalogued legacy media in read-only, root-owned book directories."""
import ctypes
import json
import os
from pathlib import Path
import shutil
import sqlite3
import stat
import tempfile

# Called after config migration. inventory() and digest() use lstat and refuse links.
MEDIA_ROOTS = (Path("/home"), Path("/external"))


def books(db):
    with sqlite3.connect(db.as_uri() + "?mode=ro", uri=True) as conn:
        conn.execute("PRAGMA trusted_schema=OFF")
        for folder, item, files in conn.execute("""
            SELECT f.path, i.path, i.libraryFiles
            FROM libraryItems AS i JOIN libraryFolders AS f
            ON f.id=i.libraryFolderId AND f.libraryId=i.libraryId
            WHERE i.isMissing=0 AND i.mediaType='book'
        """):
            library, book = Path(folder), Path(item)
            if ".." in book.parts or ".." in library.parts or not book.is_relative_to(library):
                continue
            for file in json.loads(files or "[]"):
                name = file.get("metadata", {}).get("path")
                if not name:
                    continue
                path = Path(name)
                if ".." not in path.parts and path.is_relative_to(book):
                    yield library, path


def blocked_parent(library, file):
    mount = next((p for p in MEDIA_ROOTS if library.is_relative_to(p)), None)
    if not mount or file == mount:
        return
    path = mount
    for part in file.parent.relative_to(mount).parts:
        path /= part
        st = path.lstat()
        if not stat.S_ISDIR(st.st_mode) or part.startswith("."):
            return
        if not os.access(path, os.W_OK | os.X_OK):
            if st.st_uid == 0 and path.is_relative_to(library):
                return path
            print(f"Cannot prepare media folder {path}. Check access to the library.")
            return


def repair(folder, known):
    # Do not change mixed folders, unrelated files, links or mounted filesystems.
    if not os.access(folder.parent, os.W_OK | os.X_OK) or os.path.ismount(folder):
        raise ValueError("parent is not writable or folder is a mount")
    try:
        files, size, _ = inventory(folder)
    except RuntimeError as exc:
        raise ValueError("links or special files present") from exc
    paths = {folder / k for k, v in files.items() if v is not None}
    if not paths or not paths.issubset(known):
        raise ValueError("contains files outside the catalog")
    parents = {d for p in paths for d in p.parents}
    for name, info in files.items():
        path = folder / name
        st = path.lstat()
        if (st.st_uid != 0 or st.st_dev != folder.stat().st_dev or
                (info is None and path not in parents) or (info is not None and st.st_nlink != 1)):
            raise ValueError("mixed ownership, untracked directories or linked media")
    if shutil.disk_usage(folder.parent).free < size + 64 * 1024**2:
        raise RuntimeError(f"Not enough space to prepare {folder}. Free space and retry.")
    # Both names refer to siblings. Exchange atomically, so even a power loss
    # between publication and cleanup cannot leave the library path missing.
    libc = ctypes.CDLL(None, use_errno=True)
    if not hasattr(libc, "renameat2"):
        raise ValueError("atomic exchange is unavailable")
    copy = Path(tempfile.mkdtemp(prefix=".abs-original-", dir=folder.parent))
    try:
        shutil.copytree(folder, copy, dirs_exist_ok=True, symlinks=True, copy_function=shutil.copy2)
        for name, info in files.items():
            p = copy / name
            st = p.lstat()
            if stat.S_ISLNK(st.st_mode):
                raise ValueError("file changed during migration")
            p.chmod((st.st_mode & 0o777) | (0o700 if info is None else 0o600))
        if (inventory(folder)[0] != files or
                digest(folder, files) != digest(copy, inventory(copy)[0]) or
                inventory(folder)[0] != files):
            raise RuntimeError(f"Media changed while copying {folder}. Retry after writes finish.")
        # AT_FDCWD, RENAME_EXCHANGE. Never fall back to two non-atomic renames.
        if libc.renameat2(-100, os.fsencode(folder), -100, os.fsencode(copy), 2):
            raise OSError(ctypes.get_errno(), "Cannot exchange media folders")
    except (OSError, RuntimeError, ValueError, shutil.Error):
        shutil.rmtree(copy)
        raise
    print(f"Prepared {folder}. Original media retained at {copy}")


def prepare_media(db):
    if not db.is_file() or db.is_symlink():
        return
    selected = {}
    for library, file in books(db):
        try:
            folder = blocked_parent(library, file)
        except FileNotFoundError:
            continue
        except OSError as exc:
            print(f"Cannot inspect book directory: {exc}")
            continue
        if folder:
            selected.setdefault(folder, set()).add(file)
    for folder, paths in selected.items():
        try:
            repair(folder, paths)
        except (ValueError, OSError) as exc:
            print(f"Skipped {folder}: {exc}. Check write access before editing media.")


prepare_media(base / "config" / "absdatabase.sqlite")
