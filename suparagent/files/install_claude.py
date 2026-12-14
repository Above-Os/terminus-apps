"""Install a verified CLI with bounded retries, using disk for temporary files."""
import gzip
import hashlib
import os
from pathlib import Path
import shutil
import signal
import tarfile
import tempfile
import time
import urllib.request

VERSION = os.environ["CLAUDE_CODE_VERSION"]
SHA256 = os.environ["CLAUDE_CODE_SHA256"]
LINK = Path(os.environ["LOCAL_CLAUDE_CLI_PATH"])
ROOT = LINK.parent.parent
TARGET = ROOT / f"claude-{VERSION}" / "claude"
URL = ("https://registry.npmjs.org/@anthropic-ai/claude-code-linux-x64/-/"
       f"claude-code-linux-x64-{VERSION}.tgz")


def verified(path):
    if not path.is_file() or path.is_symlink():
        return False
    with path.open("rb") as src:
        digest = hashlib.sha256()
        for chunk in iter(lambda: src.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest() == SHA256


def download():
    with tempfile.TemporaryDirectory(dir=ROOT) as tmp:
        binary = Path(tmp) / "claude"
        with urllib.request.urlopen(URL, timeout=20) as response:
            with gzip.GzipFile(fileobj=response) as stream, tarfile.open(
                fileobj=stream, mode="r|", bufsize=65536
            ) as archive:
                for member in archive:
                    if member.name == "package/claude" and member.isfile():
                        if member.size > 512 * 1024 * 1024:
                            raise ValueError("Oversized executable")
                        with archive.extractfile(member) as src, binary.open("wb") as dst:
                            shutil.copyfileobj(src, dst, 65536)
                        break
        if not verified(binary):
            raise ValueError("Claude executable failed verification")
        binary.chmod(0o755)
        binary.replace(TARGET)


def timeout(*_):
    raise TimeoutError("Download deadline exceeded")


def main():
    TARGET.parent.mkdir(parents=True, exist_ok=True)
    LINK.parent.mkdir(parents=True, exist_ok=True)
    if not verified(TARGET):
        LINK.unlink(missing_ok=True)
        signal.signal(signal.SIGALRM, timeout)
        for attempt in (1, 2):
            try:
                signal.alarm(180)
                download()
                break
            except (OSError, ValueError, tarfile.TarError, EOFError) as exc:
                print(f"Claude Code attempt {attempt} failed: {exc}", flush=True)
                if attempt == 2:
                    raise
                time.sleep(2)
            finally:
                signal.alarm(0)
    TARGET.chmod(0o755)
    pending = LINK.with_suffix(".new")
    pending.unlink(missing_ok=True)
    pending.symlink_to(TARGET)
    pending.replace(LINK)
    for old in ROOT.glob("claude-*"):
        if old != TARGET.parent:
            shutil.rmtree(old, ignore_errors=True)


if __name__ == "__main__":
    main()
