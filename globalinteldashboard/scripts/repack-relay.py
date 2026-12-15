#!/usr/bin/env python3
"""Build the two-platform AIS relay OCI layout locally. No daemon or push.

Run from the chart directory with Python 3.10+ and a new output directory:
    python scripts/repack-relay.py ../relay-oci --cache ../relay-cache
"""
import argparse
import gzip
import hashlib
import io
import json
import tarfile
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from pathlib import Path
from urllib.request import Request, urlopen

REPOSITORY = "koala73/worldmonitor-ais-relay"
REVISION = "9ff4c72bb3fc80b303ad9fe436bc2ad0cef82932"
INDEX = "sha256:4bd8fae2b37385b71388a404590651f96bac2c4a5519d1b686307a88b41ac233"
OCI = "application/vnd.oci.image."
ARCHES = {"amd64", "arm64"}
KEEP = 9


def digest(data):
    return "sha256:" + hashlib.sha256(data).hexdigest()


@lru_cache(maxsize=1)
def pull_token():
    url = f"https://ghcr.io/token?service=ghcr.io&scope=repository:{REPOSITORY}:pull"
    with urlopen(url, timeout=30) as response:
        return json.load(response)["token"]


def read_blob(cache, sha, kind="blobs"):
    path = cache / sha.removeprefix("sha256:")
    if path.exists():
        data = path.read_bytes()
    else:
        request = Request(f"https://ghcr.io/v2/{REPOSITORY}/{kind}/{sha}", headers={
            "Authorization": "Bearer " + pull_token(),
            "Accept": OCI + "index.v1+json, " + OCI + "manifest.v1+json, */*",
        })
        with urlopen(request, timeout=120) as response:
            data = response.read()
    if digest(data) != sha:
        raise ValueError(f"Digest mismatch for {sha}")
    if not path.exists():
        path.write_bytes(data)
    return data


def write_blob(folder, data, media):
    if isinstance(data, dict):
        data = json.dumps(data, separators=(",", ":")).encode()
    sha = digest(data)
    (folder / sha[7:]).write_bytes(data)
    return {"digest": sha, "size": len(data), "mediaType": OCI + media}


def combine(cache, layers, diff_ids):
    # This revision only repeats directory entries. Reject other overlay
    # semantics instead of silently changing the contents of a later build.
    entries = {}
    for layer, diff_id in zip(layers, diff_ids, strict=True):
        raw = gzip.decompress(read_blob(cache, layer["digest"]))
        if digest(raw) != diff_id:
            raise ValueError(f"Unexpected uncompressed layer {diff_id}")
        with tarfile.open(fileobj=io.BytesIO(raw)) as archive:
            for item in archive:
                if ".wh." in item.name or not (item.isdir() or item.isfile() or item.issym()):
                    raise ValueError(f"Unsupported entry {item.name}")
                if item.name in entries and not (item.isdir() and entries[item.name][0].isdir()):
                    raise ValueError(f"Overlapping path {item.name}")
                entries[item.name] = (item, archive.extractfile(item).read() if item.isfile() else None)

    result = io.BytesIO()
    with tarfile.open(fileobj=result, mode="w", format=tarfile.PAX_FORMAT) as archive:
        for item, content in entries.values():
            archive.addfile(item, io.BytesIO(content) if content is not None else None)
    return result.getvalue()


def repack(cache, folder, platform, manifest):
    config = json.loads(read_blob(cache, manifest["config"]["digest"]))
    if config["config"]["Labels"]["org.opencontainers.image.revision"] != REVISION:
        raise ValueError("Unexpected upstream revision")
    history = config["history"]
    active = [i for i, entry in enumerate(history) if not entry.get("empty_layer")]
    layers = manifest["layers"]
    diff_ids = config["rootfs"]["diff_ids"]
    if not (len(active) == len(layers) == len(diff_ids) == 129):
        raise ValueError("Unexpected upstream layer count")
    if any(not history[i]["created_by"].startswith("COPY ") for i in active[KEEP:]):
        raise ValueError("Only the final COPY instructions may be combined")

    for layer in layers[:KEEP]:
        data = read_blob(cache, layer["digest"])
        (folder / layer["digest"][7:]).write_bytes(data)
    raw = combine(cache, layers[KEEP:], diff_ids[KEEP:])
    entry = {"created_by": "Merge final 120 upstream COPY layers (9ff4c72)"}
    config["history"] = history[:active[KEEP]] + [entry] + history[active[-1] + 1:]
    config["rootfs"]["diff_ids"] = diff_ids[:KEEP] + [digest(raw)]
    merged = write_blob(folder, gzip.compress(raw, compresslevel=9, mtime=0), "layer.v1.tar+gzip")
    manifest["layers"] = layers[:KEEP] + [merged]
    manifest["config"] = write_blob(folder, config, "config.v1+json")
    return dict(**write_blob(folder, manifest, "manifest.v1+json"), platform=platform)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="New OCI layout directory")
    parser.add_argument("--cache", type=Path, default=Path("relay-cache"), help="SHA-256 blob cache")
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    index = json.loads(read_blob(args.cache, INDEX, "manifests"))
    jobs = []
    for ref in index["manifests"]:
        platform = ref["platform"]
        if platform["os"] == "linux" and platform["architecture"] in ARCHES:
            manifest = json.loads(read_blob(args.cache, ref["digest"], "manifests"))
            jobs.append((platform, manifest))
    if len(jobs) != 2 or {p["architecture"] for p, _ in jobs} != ARCHES:
        raise ValueError("Expected both Linux architectures")

    # Fetch each blob once, including layers shared by the two platforms.
    blobs = {layer["digest"] for _, m in jobs for layer in m["layers"] + [m["config"]]}
    with ThreadPoolExecutor(max_workers=8) as pool:
        for _ in pool.map(lambda sha: read_blob(args.cache, sha), blobs):
            pass

    args.output.mkdir()
    folder = args.output / "blobs" / "sha256"
    folder.mkdir(parents=True)
    manifests = [repack(args.cache, folder, p, m) for p, m in jobs]
    layout = {"schemaVersion": 2, "mediaType": OCI + "index.v1+json", "manifests": manifests}
    (args.output / "oci-layout").write_text('{"imageLayoutVersion":"1.0.0"}')
    data = json.dumps(layout).encode()
    (args.output / "index.json").write_bytes(data)
    print("OCI index", digest(data))


if __name__ == "__main__":
    main()
