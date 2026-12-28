# embeddinggemma2

Olares application for `onnx-community/embeddinggemma-2-ONNX`, served by IREmbeddingServer through model-console.

## Runtime contract

- `ENGINE_KIND=multimodalembed`; model-console proxies to `multimodalembed:8080`.
- The model revision is pinned to `daa72c51243991dfcaf9f9137d2c573d8f7790c0` and downloads the fusion, vision, and audio ONNX graphs plus their external data.
- Text and image use `POST /v1/embeddings`.
- Audio, video, and ordered text/media input use `POST /v1/embedding-tasks` and `/v1/tasks/{id}` lifecycle routes.
- `/var/lib/irembed/tasks` is backed by appData and prepared for UID/GID 1000.
- Hugging Face artifacts use the shared appCommon cache.

## Pinned images

| Mode | Image | `ACCELERATOR` |
|---|---|---|
| CPU | `beclab/embed-server:v0.2.2-onnx-cpu` | `cpu` |
| NVIDIA (CUDA 12, amd64) | `beclab/embed-server:v0.2.2-onnx-cuda12-amd64` | `nvidia` |
| NVIDIA (CUDA 13) | `beclab/embed-server:v0.2.2-onnx-cuda13` | `nvidia` |
| NVIDIA GB10 | `beclab/embed-server:v0.2.2-onnx-cuda13-gb10-arm64` | `nvidia-gb10` |

CUDA 12 support is limited to amd64. CUDA 13 uses the multi-architecture image, while GB10 uses the dedicated ARM64 Blackwell image. NVIDIA modes use Olares GPU injection; standard NVIDIA reserves 6144 MiB through HAMi.

The `v0.2.2` images above are published in Docker Hub. Older CUDA images predate the asymmetric retrieval contract and must not be substituted.
