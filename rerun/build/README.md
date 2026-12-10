# Web image source

The packaged application is based on [Rerun v0.34.2](https://github.com/rerun-build/rerun/tree/837c83fa83ff3d44e7fad16e78f08cf6e1090024). The Dockerfile and JavaScript files in this directory are the Olares packaging changes. To rebuild, check out that commit, apply `email-login.patch` with `git apply`, copy `mail/`, `configure.mjs` and `migrate.mjs` from this directory to the checkout root, and build that context with this Dockerfile for linux/amd64. The server prepares the account, requests an OTP from local Supabase and delivers it through the Olares user's SMTP settings. The browser verifies the OTP directly through the existing Supabase Auth proxy. The browser engine uses the upstream published image.

Upstream application code is covered by the [GNU AGPL v3](https://github.com/rerun-build/rerun/blob/v0.34.2/LICENSE). The independently drawn Market artwork does not use the upstream logo or characters.
