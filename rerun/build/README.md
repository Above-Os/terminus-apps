# Web image source

The packaged application is based on [Rerun v0.34.2](https://github.com/rerun-build/rerun/tree/837c83fa83ff3d44e7fad16e78f08cf6e1090024). The Dockerfile and JavaScript files in this directory are the Olares packaging changes. To rebuild, check out that commit, apply `email-login.patch` with `git apply`, copy `mail/`, `configure.mjs` and `migrate.mjs` from this directory to the checkout root, and build that context with this Dockerfile for linux/amd64. The server prepares the account, requests an OTP from local Supabase and delivers it through the Olares user's SMTP settings. The browser verifies the OTP directly through the existing Supabase Auth proxy. The browser engine uses the upstream published image.

Upstream application code is covered by the [GNU AGPL v3](https://github.com/rerun-build/rerun/blob/v0.34.2/LICENSE). The independently drawn Market artwork does not use the upstream logo or characters.

## Local Supabase integration

The verified target is the stock Supabase 0.0.15 Market chart. Its internal entrance supplies the API address; it does not export the derived API credentials to consumer apps. Rerun accepts the two legacy project keys from its administrator. The Web process rejects swapped roles before writing public configuration. SMTP settings are inherited from the current Olares user, including OLARES_USER_SMTP_FROM_ADDRESS.

An empty project is initialized automatically. Existing projects with unrelated migration history are rejected to avoid running upstream application migrations against the wrong database. A recognized Rerun project retains its migration history on restart.
