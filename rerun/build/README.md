# Rerun Web image for Olares

The Web image is based on Rerun 0.34.2, upstream commit `837c83fa83ff3d44e7fad16e78f08cf6e1090024`. The engine uses the upstream published image. The Market artwork is original. Upstream application code is covered by the [GNU AGPL v3](https://github.com/rerun-build/rerun/blob/v0.34.2/LICENSE).

## Build the Web image

Check out the upstream commit and apply `email-login.patch`. Copy `mail/`, `isolation/`, `configure.mjs` and `private-database.mjs` from this directory to the checkout root. Then build the amd64 image from the checkout root:

```sh
docker build --platform linux/amd64 -f <chart>/build/Dockerfile -t rerun-web .
```

The image contains the Next.js server, the upstream Supabase migrations and seed, and the Olares runtime scripts in `/opt/rerun`. The chart sets an explicit command for every container that uses it.

## Installation and upgrades

The installer discovers the existing same-user Supabase app and uses the two project keys supplied at installation. The project management endpoint provisions a dedicated logical database and installation-specific PostgreSQL roles. The installer checks the database identity through the session pool before preparing it. Auth and application migrations run against that database. Its migration history, role names, bucket registry and credentials survive a Market upgrade. Preserve the `rerun-installer` and `rerun-keys` Secrets when restoring the app.

Pods in other app namespaces cannot reach Supabase's in-cluster services, so the installer and runtime connect through the session pool port that Supabase publishes on the Olares node. The chart reads that port from the Supabase application record at deployment time and stops with an error if Supabase is missing or does not publish it.

## Runtime access

- Rerun runs a private Auth endpoint and a PostgREST endpoint against its own database on the existing PostgreSQL server. The Web server sends the six-digit sign-in email through the Olares user's SMTP service and follows its security setting. The browser receives the Rerun public key. Both original project keys remain server-side.
- Files use the existing Supabase Storage service. A Rerun-side adapter maps supported logical buckets to installation-specific physical names. The adapter accepts writes with the private Rerun service token and forwards them using the server-only shared Storage service key. Public and signed downloads use the shared anon key. The mapping is recorded in the private database.
- For this pinned Web client, the realtime endpoint supports its PostgreSQL change subscriptions, private workspace cursor broadcasts and presence messages. It consumes notifications from the Rerun database and reads rows through PostgREST with the subscriber's access token. Cursor delivery checks workspace membership. Delete notifications contain keys for rows previously observed by the subscription. This adapter targets Rerun's client, not arbitrary Supabase Realtime consumers.
- Engine files remain in Olares app data. Supabase Storage objects, the private database, engine files and installation secrets must be backed up together.
