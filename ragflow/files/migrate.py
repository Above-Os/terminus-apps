from pathlib import Path as P
import os, stat, shutil, hashlib, json, sys, time

os.umask(0o077)
base = P("/vault")
base.chmod(0o700)
temp = base / "pending"
original = base / "v0"
gate = P("/test")
roots = ["minio", "es", "infinity", "redis"]


def require(ok, why):
    if not ok:
        raise RuntimeError(why)


def checkspace(size, files, where=base):
    s = os.statvfs(where)
    free = s.f_bavail * s.f_frsize
    print("available", free, "required", size, flush=True)
    require(
        free >= size and (not s.f_files or s.f_favail > files + 4096),
        "Insufficient free disk space or inodes before migration",
    )


def scan(p, hashes=False):
    out = {}

    def visit(d):
        for f in d.iterdir():
            s = f.lstat()
            if stat.S_ISDIR(s.st_mode):
                visit(f)
            else:
                require(
                    stat.S_ISREG(s.st_mode) and os.access(f, os.R_OK),
                    "Unsupported or unreadable legacy file",
                )
                out[str(f.relative_to(p))] = (
                    [s.st_size, s.st_mtime_ns] if not hashes else [s.st_size, digest(f)]
                )

    visit(p)
    return out


def digest(f):
    with f.open("rb") as fd:
        return hashlib.file_digest(fd, "sha256").hexdigest()


def state():
    return {r: scan(P("/old") / r) for r in roots}


def flush(p):
    for root, dirs, files in os.walk(p, topdown=False):
        for name in files + [""]:
            fd = os.open(os.path.join(root, name), os.O_RDONLY)
            try:
                os.fsync(fd)
            finally:
                os.close(fd)


def commit(p, name):
    flush(p)
    p.rename(base / name)
    fd = os.open(base, os.O_RDONLY)
    os.fsync(fd)
    os.close(fd)


def sync_dir(p):
    fd = os.open(p, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def sql_ok(p):
    require(stat.S_ISREG(p.lstat().st_mode) and p.stat().st_size > 0, "Missing database backup")
    tables = {b"knowledgebase", b"document", b"conversation", b"user"}
    with p.open("rb") as f:
        for line in f:
            if line.startswith(b"CREATE TABLE "):
                tables.discard(line.split(b"\x60")[1])
    require(not tables, "Database dump is incomplete")


def verify():
    require(original.is_dir() and not original.is_symlink(), "Missing snapshot")
    sql_ok(original / "db.sql")
    expected = json.loads((original / "SHA256.json").read_text())
    actual = scan(original, True)
    del actual["SHA256.json"]
    require(actual == expected and "db.sql" in expected, "Invalid snapshot manifest or checksums")
    return expected


def subtree(files, root):
    prefix = root + "/"
    return {k[len(prefix) :]: v for k, v in files.items() if k.startswith(prefix)}


def retire(reason):
    # Never rotate a snapshot after the write boundary. Retain all displaced copies.
    require(not (base / "started").exists(), "Already committed")
    expected = verify()
    stamp = str(time.time_ns())
    pairs = [(P("/index"), "es"), (P("/next"), "minio")]
    for parent, root in pairs:
        work = parent / "store"
        if work.exists():
            require(
                not work.is_symlink() and scan(work, True) == subtree(expected, root),
                "Unrecognized working data. Preserve for manual recovery.",
            )
    for parent, _ in pairs:
        if (parent / "store").exists():
            (parent / "store").rename(parent / ("previous-" + stamp))
            sync_dir(parent)
    original.rename(base / ("previous-" + stamp))
    sync_dir(base)
    (gate / "changed").touch()
    raise RuntimeError(reason + ". Retained previous copies. Stop writers and recreate the pod.")


def begin():
    rows = int((gate / "rows").read_text())
    version = (gate / "version").read_text().strip()
    logs = P("/logs")
    fresh = base / "fresh"
    ready = logs / ".start-final/ready"
    if ready.is_file():
        require(
            rows
            and version == "final"
            and P("/next/store/.minio.sys/format.json").is_file()
            and P("/index/store/_state").is_dir(),
            "Database or files missing. Restore matching data and credentials; do not reinstall.",
        )
        return "resume"
    if fresh.is_dir():
        require(
            not original.exists()
            and not (base / "started").exists()
            and not any(any((P("/old") / r).iterdir()) for r in roots),
            "Unexpected legacy data",
        )
        return "fresh"
    if (base / "started").exists():
        verify()
        require(
            not (logs / ".rc-started").exists() or (logs / ".rc-started/ok").is_file(),
            "RC1 interrupted. Preserve vault/v0 and follow recovery instructions.",
        )
        require(
            rows
            and P("/next/store/.minio.sys/format.json").is_file()
            and P("/index/store/_state").is_dir(),
            "Working set missing",
        )
        if (logs / ".rc-started/ok").is_file():
            require((base / "counts").is_file(), "Missing baseline counts")
            shutil.copyfile(base / "counts", gate / "before")
            return "checkpoint" if not (base / "rc1.sql").is_file() else "final"
        require(version == "v0.27.2", "Unexpected database before RC1")
        return "legacy"
    require(
        not (logs / ".start-final").exists() and not (logs / ".rc-started").exists(),
        "Missing migration state",
    )
    if not rows:
        require(
            not any(base.iterdir())
            and not any(any((P("/old") / r).iterdir()) for r in roots)
            and not any(P("/index").iterdir())
            and not any(P("/next").iterdir()),
            "Existing files but empty database. Restore the original MySQL backup.",
        )
        checkspace(2**30, 0)
        fresh.mkdir()
        sync_dir(base)
        return "fresh"
    require(version == "v0.27.2", "Only 0.27.2 is supported")
    time.sleep(35)
    files = state()
    require(
        ".minio.sys/format.json" in files["minio"]
        and "node.lock" in files["es"]
        and any("segments_" in f for f in files["es"]),
        "Incomplete source storage",
    )
    n = sum(map(len, files.values()))
    size = sum(((s + 4095) // 4096) * 4096 for r in files.values() for s, _ in r.values())
    if original.exists():
        expected = verify()
        if any(scan(P("/old") / r, True) != subtree(expected, r) for r in roots):
            retire("Legacy files changed")
    checkspace(
        (1 if original.exists() else 2) * size
        + 6 * int((gate / "bytes").read_text())
        + n * 8192
        + 2**30,
        2 * n,
    )
    (gate / "inventory").write_text(json.dumps(files))
    return "legacy"


def working(r, parent, expected):
    stage = parent / ".ragflow-copy"
    target = parent / "store"
    source = original / r
    require(not stage.is_symlink() and not target.is_symlink(), "Unexpected symbolic link")
    if stage.exists():
        shutil.rmtree(stage)
    if target.exists():
        require(
            scan(target, True) == expected,
            "Unexpected working files. Keep the backup and restore.",
        )
        return
    require(
        all(p.name.startswith("previous-") for p in parent.iterdir()), "Unexpected working files"
    )
    try:
        shutil.copytree(source, stage, symlinks=True, copy_function=shutil.copyfile)
        require(scan(stage, True) == expected, "Working copy mismatch")
        flush(stage)
        stage.rename(target)
        sync_dir(parent)
    finally:
        if stage.is_dir():
            shutil.rmtree(stage)


def snapshot():
    seed = base / "seed.sql"
    if not original.exists():
        sql_ok(seed)
        require(
            digest(seed) == (gate / "seed.sha").read_text().split()[0],
            "SQL seed checksum mismatch",
        )
        if temp.exists():
            shutil.rmtree(temp)
        temp.mkdir()
        try:
            require(
                state() == json.loads((gate / "inventory").read_text()),
                "Source changed during backup",
            )
            shutil.copyfile(seed, temp / "db.sql")
            sql_ok(temp / "db.sql")
            require(digest(seed) == digest(temp / "db.sql"), "SQL copy mismatch")
            manifest = {"db.sql": [seed.stat().st_size, digest(seed)]}
            for r in roots:
                src = P("/old") / r
                shutil.copytree(src, temp / r, copy_function=shutil.copyfile, symlinks=True)
                entries = scan(src, True)
                require(entries == scan(temp / r, True), "Backup checksum mismatch")
                manifest.update({r + "/" + k: v for k, v in entries.items()})
            require(
                state() == json.loads((gate / "inventory").read_text()), "Legacy files changed"
            )
            (temp / "SHA256.json").write_text(json.dumps(manifest))
            commit(temp, "v0")
        finally:
            if temp.is_dir():
                shutil.rmtree(temp)
    expected = verify()
    seed.unlink(missing_ok=True)
    for r in roots:
        if scan(P("/old") / r, True) != subtree(expected, r):
            retire("Stale backup")
    working("es", P("/index"), subtree(expected, "es"))
    working("minio", P("/next"), subtree(expected, "minio"))
    print("verified backup and working copies", len(scan(original)))


require(not (gate / "changed").exists(), "Source changed. Stop writers and recreate the pod.")
if sys.argv[1] == "plan":
    mode = begin()
    (gate / "plan").write_text(mode)
    print("plan", mode)
elif (gate / "plan").read_text() == "legacy" and not (base / "started").exists():
    if sys.argv[1] == "snapshot":
        snapshot()
    elif sys.argv[1] == "commit":
        if digest(base / "check.sql") != digest(original / "db.sql"):
            retire("MySQL changed during snapshot")
        shutil.copyfile(gate / "before", base / "counts")
        (base / "check.sql").unlink()
        (base / "started").mkdir()
        sync_dir(base)
        print("consistent SQL confirmed")
