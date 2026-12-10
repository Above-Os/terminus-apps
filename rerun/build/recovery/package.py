"""Build the administrator recovery chart from the original 0.1.7 source."""
import argparse
import io
from pathlib import Path
import subprocess
import tarfile

SOURCE = "0c9166a146d18263349fb3d1a799a4b1b08d9ed0"
OVERLAYS = Path(__file__).resolve().parent
ROOT = OVERLAYS.parents[2]
FILES = ["Chart.yaml", "OlaresManifest.yaml", "values.yaml", "owners",
         ".helmignore", "templates", "i18n"]


def build(output, pool_port):
    if not 1 <= pool_port <= 65535:
        raise ValueError("Enter the session pool port of the original project")
    chart = subprocess.check_output(
        ["git", "archive", "--format=tar", SOURCE + ":rerun", "--",
         *FILES], cwd=ROOT)
    package = io.BytesIO()
    with tarfile.open(fileobj=io.BytesIO(chart)) as source, tarfile.open(fileobj=package, mode="w:gz") as target:
        for member in source:
            if not member.isfile():
                continue
            data = source.extractfile(member).read().replace(b"\r\n", b"\n")
            member.name = "rerun/" + member.name
            if member.name in {"rerun/Chart.yaml", "rerun/OlaresManifest.yaml"}:
                data = data.replace(b"version: 0.1.7\n", b"version: 0.1.12\n")
            elif member.name == "rerun/templates/secret.yaml":
                data += (OVERLAYS / "installer-secret.tpl").read_bytes()
            elif member.name == "rerun/templates/rerun.yaml":
                containers = b"      containers:\n"
                if data.count(containers) != 1:
                    raise ValueError("Unexpected legacy deployment")
                data = data.replace(containers, (OVERLAYS / "guard.yaml").read_bytes() + containers)
            elif member.name == "rerun/values.yaml":
                data += f"\nsessionPoolPort: {pool_port}\n".encode()
            member.size = len(data)
            target.addfile(member, io.BytesIO(data))
    with output.open("xb") as archive:
        archive.write(package.getvalue())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--pool-port", type=int, default=45432)
    args = parser.parse_args()
    build(args.output, args.pool_port)
