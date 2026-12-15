# Global Intel Dashboard

This is an independent Olares package based on [World Monitor at 9ff4c72](https://github.com/koala73/worldmonitor/tree/9ff4c72bb3fc80b303ad9fe436bc2ad0cef82932). The upstream project does not endorse this package.

## Source and license

[Download the matching source archive](https://github.com/koala73/worldmonitor/archive/9ff4c72bb3fc80b303ad9fe436bc2ad0cef82932.tar.gz) or check out commit `9ff4c72bb3fc80b303ad9fe436bc2ad0cef82932`. See the [AGPL-3.0 license](https://github.com/koala73/worldmonitor/blob/9ff4c72bb3fc80b303ad9fe436bc2ad0cef82932/LICENSE) and [trademark policy](https://github.com/koala73/worldmonitor/blob/9ff4c72bb3fc80b303ad9fe436bc2ad0cef82932/TRADEMARK.md).

The web, seeders and Redis REST images mirror the upstream build. The relay uses the same source and runtime configuration. Its layer layout differs to accommodate the Docker image mirror. The upstream build files are [Dockerfile](https://github.com/koala73/worldmonitor/blob/9ff4c72bb3fc80b303ad9fe436bc2ad0cef82932/Dockerfile), [Dockerfile.relay](https://github.com/koala73/worldmonitor/blob/9ff4c72bb3fc80b303ad9fe436bc2ad0cef82932/Dockerfile.relay), [Dockerfile.seeders](https://github.com/koala73/worldmonitor/blob/9ff4c72bb3fc80b303ad9fe436bc2ad0cef82932/Dockerfile.seeders) and [Dockerfile.redis-rest](https://github.com/koala73/worldmonitor/blob/9ff4c72bb3fc80b303ad9fe436bc2ad0cef82932/docker/Dockerfile.redis-rest).

## Rebuild the relay image layout

Run [repack-relay.py](scripts/repack-relay.py) from this directory using Python 3.10 or newer. It only uses the standard library. Choose an empty parent location for the new output directory outside the chart. The cache can be reused.

```sh
python scripts/repack-relay.py ../relay-oci --cache ../relay-cache
```

The script downloads the pinned public GHCR index and verifies each digest. For Linux amd64 and arm64 it keeps the first nine layers and merges the final 120 COPY layers into a single layer. It writes a local OCI layout without publishing it. The generated index omits the original attestations, which apply to the upstream manifests only.

| Artifact | Reference |
| --- | --- |
| Upstream | `ghcr.io/koala73/worldmonitor-ais-relay@sha256:4bd8fae2b37385b71388a404590651f96bac2c4a5519d1b686307a88b41ac233` |
| Local OCI index with CPython 3.12.10 on Windows | `sha256:a72594496b62657f2c9119c850cf186f16c2f42d71a1c37429a7fe6fe9e188c3` |
| Olares mirror | `docker.io/beclab/harveyff-worldmonitor-ais-relay:sha-9ff4c72-compact` |

Compression and registry manifest conversion can change digests. Compare the platform-specific `rootfs.diff_ids` and runtime `config` with the mirrored image when validating another build.

## Listing images

The map, search and display settings views are crops of Chrome screenshots captured from our local deployment of this version. The icon uses the [upstream Earth texture](https://github.com/koala73/worldmonitor/blob/9ff4c72bb3fc80b303ad9fe436bc2ad0cef82932/public/textures/earth-blue-marble.webp).
