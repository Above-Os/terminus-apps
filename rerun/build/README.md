# Web image source

The packaged application is based on [Rerun v0.34.2](https://github.com/rerun-build/rerun/tree/837c83fa83ff3d44e7fad16e78f08cf6e1090024). The Dockerfile and JavaScript files in this directory are the Olares packaging changes. To rebuild, copy the two JavaScript files to the root of that checkout and run Docker Buildx from there using this Dockerfile and the linux/amd64 platform. The unmodified upstream migrations and seed are included in the resulting image. The browser engine uses the upstream published image.

Upstream application code is covered by the [GNU AGPL v3](https://github.com/rerun-build/rerun/blob/v0.34.2/LICENSE). The independently drawn Market artwork does not use the upstream logo or characters.
