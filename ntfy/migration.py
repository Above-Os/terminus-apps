"""Preserve ntfy's cache across the transition to UID 1000."""
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import sys
import time

os.umask(0o077)
root = Path("/transfer")
live = root / "current"
old = Path("/legacy/cache.db")
stage = root / "export"
exporting = sys.argv[1] == "export"


def require(ok, message):
    if not ok:
        sys.exit(message)


def active(db):
    rows = db.execute(
        "SELECT mid, attachment_size, attachment_expires FROM messages "
        "WHERE attachment_expires > ? AND attachment_deleted = 0", (int(time.time()),)
    )
    result = {}
    for mid, size, expires in rows:
        require(re.fullmatch(r"[a-zA-Z0-9]{12}", mid) and mid not in result and size >= 0,
                "Invalid local attachment record")
        result[mid] = (size, expires)
    return result


def download(mid, size):
    # Never follow a message URL or a redirect. Only request the local file ID.
    conn = http.client.HTTPConnection("ntfy", PORT, timeout=20)
    try:
        conn.request("GET", "/file/" + mid)
        response = conn.getresponse()
        require(response.status == 200, "Cannot retrieve a live attachment. Keep the old server running.")
        with (stage / mid).open("xb") as out:
            digest = hashlib.sha256()
            remaining = size
            while chunk := response.read(min(remaining + 1, 65536)):
                remaining -= len(chunk)
                require(remaining >= 0, "Attachment exceeds recorded size")
                out.write(chunk)
                digest.update(chunk)
            require(remaining == 0, "Incomplete attachment")
        return digest.hexdigest()
    finally:
        conn.close()


require(not live.is_symlink() and not stage.is_symlink() and not old.is_symlink(), "Unexpected cache link")
if live.exists():
    require((live / ".ready").is_file(), "Unknown target cache, refusing to overwrite it")
    sys.exit(0)

if exporting:
    if stage.exists():
        shutil.rmtree(stage)
    if not old.exists():
        sys.exit(0)
    with sqlite3.connect(old.as_uri() + "?mode=ro", uri=True) as db:
        files = active(db)
    stage.mkdir()
    manifest = {}
    for mid, (size, expires) in files.items():
        if expires > time.time():
            manifest[mid] = [size, expires, download(mid, size)]
    (stage / "index.json").write_text(json.dumps(manifest))
    print("Exported", len(manifest), "attachments")
    sys.exit(0)

# Recreate stops the legacy writer before the init container runs. Take the
# SQLite snapshot here, then check the final list against the staged files.
tmp = root / "building"
require(not tmp.is_symlink(), "Unexpected staging link")
if tmp.exists():
    shutil.rmtree(tmp)
tmp.mkdir()
dest = tmp / "attachments"
dest.mkdir()
if old.exists():
    with sqlite3.connect(old.as_uri() + "?mode=ro", uri=True) as source, sqlite3.connect(tmp / "cache.db") as target:
        source.backup(target)
        require(target.execute("PRAGMA quick_check").fetchall() == [("ok",)], "Invalid database copy")
        files = active(target)
    if files:
        index = stage / "index.json"
        require(index.is_file() and not index.is_symlink(), "No attachment export. Resume the previous version before upgrading.")
        manifest = json.loads(index.read_text())
        for mid, (size, expires) in files.items():
            record = manifest.get(mid)
            require(record and record[:2] == [size, expires], "Attachments changed. Restore the previous version and retry without publishing.")
            path = stage / mid
            require(not path.is_symlink() and path.is_file() and path.stat().st_size == size, "Invalid staged attachment")
            with path.open("rb") as inp:
                require(hashlib.file_digest(inp, "sha256").hexdigest() == record[2], "Attachment checksum mismatch")
            os.link(path, dest / mid)
    print("Restored", len(files), "attachments")
(tmp / ".ready").touch()
tmp.rename(live)
if stage.exists():
    shutil.rmtree(stage)
