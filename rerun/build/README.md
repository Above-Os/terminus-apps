# Rerun Web image for Olares

The Web image is based on Rerun 0.34.2, upstream commit `837c83fa83ff3d44e7fad16e78f08cf6e1090024`. The engine uses the upstream published image. The Market artwork is original. Upstream application code is covered by the [GNU AGPL v3](https://github.com/rerun-build/rerun/blob/v0.34.2/LICENSE).

## Build the isolated image

From the chart directory, build the amd64 runtime overlay. Its Dockerfile pins the previous Olares Web image by digest and installs the Node dependencies from the lockfile.

```sh
docker build --platform linux/amd64 -f build/isolation/Dockerfile -t rerun-web:isolated build
```

To rebuild the underlying Web image from source, check out the upstream commit, apply `email-login.patch`, copy `mail/`, `configure.mjs` and `migrate.mjs` to the checkout root, then build with the top-level packaging Dockerfile in this directory. The isolated chart sets explicit commands for every container that uses this image.

## Installation and upgrades

The installer discovers the existing same-user Supabase app and uses the two project keys supplied at installation. The project management endpoint provisions a dedicated logical database and installation-specific PostgreSQL roles. The installer checks the database identity through the session pool before preparing it. Auth and application migrations run against that database. Its migration history, role names, bucket registry and credentials survive a Market upgrade. Preserve the `rerun-installer` and `rerun-keys` Secrets when restoring the app.

The default pool mapping is TCP 45432 on the Olares node. A chart maintainer testing an instance with a different mapped port can set `sessionPoolPort`. Upgrading directly from the legacy dedicated-project layout is blocked to protect existing workspaces.

## Runtime access

- Rerun runs a private Auth endpoint and a PostgREST endpoint against its own database on the existing PostgreSQL server. The Web server sends the six-digit sign-in email through the Olares user's SMTP service. The browser receives the Rerun public key. Both original project keys remain server-side.
- Files use the existing Supabase Storage service. A Rerun-side adapter maps supported logical buckets to installation-specific physical names. The adapter accepts writes with the private Rerun service token and forwards them using the server-only shared Storage service key. Public and signed downloads use the shared anon key. The mapping is recorded in the private database.
- For this pinned Web client, the realtime endpoint supports its PostgreSQL change subscriptions, private workspace cursor broadcasts and presence messages. It consumes notifications from the Rerun database and reads rows through PostgREST with the subscriber's access token. Cursor delivery checks workspace membership. Delete notifications contain keys for rows previously observed by the subscription. This adapter targets Rerun's client, not arbitrary Supabase Realtime consumers.
- Engine files remain in Olares app data. Supabase Storage objects, the private database, engine files and installation secrets must be backed up together.
