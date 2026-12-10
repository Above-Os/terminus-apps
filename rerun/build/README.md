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

The default pool mapping is TCP 45432 on the Olares node. A chart maintainer testing an instance with a different mapped port can set `sessionPoolPort`. Chart 0.1.11 can upgrade the original 0.1.7 dedicated-project layout in place. Helm detects the old Rerun Secret, checks the supplied service key against the original and retains the installation marker across retries. Existing isolated installations skip the legacy import.

### Legacy import

The initializer verifies the pinned upstream migration history and seed in the source. It reads only application tables present in the new Rerun schema, selects email identities through the legacy Rerun profile, and preserves user IDs, workspace IDs, sealed application records and sequence positions. Passwords, active sessions, pending actions and unrelated Auth users are excluded. Verified MFA, SSO, anonymous, phone and non-email identities require review. The original email receives a fresh sign-in code after cutover.

The importer stages rows in the destination connection and verifies row counts and content digests against the source and the restored database. Business records and the completion marker commit in one destination transaction. On repeat startup it recognizes that marker. The source project remains available for recovery. Keep legacy Rerun writers quiescent during the copy.

The installer copies supported Rerun Storage objects into registered installation-specific buckets and checks the SHA-256 of each source and destination object. It checks bucket visibility and verifies a workspace or user namespace or a persisted asset reference. Review ambiguous objects before upgrading. The engine data path stays in place. The upgrade preserves the existing engine and application sealing secrets.

## Runtime access

- Rerun runs a private Auth endpoint and a PostgREST endpoint against its own database on the existing PostgreSQL server. The Web server sends the six-digit sign-in email through the Olares user's SMTP service. The browser receives the Rerun public key. Both original project keys remain server-side.
- Files use the existing Supabase Storage service. A Rerun-side adapter maps supported logical buckets to installation-specific physical names. The adapter accepts writes with the private Rerun service token and forwards them using the server-only shared Storage service key. Public and signed downloads use the shared anon key. The mapping is recorded in the private database.
- For this pinned Web client, the realtime endpoint supports its PostgreSQL change subscriptions, private workspace cursor broadcasts and presence messages. It consumes notifications from the Rerun database and reads rows through PostgREST with the subscriber's access token. Cursor delivery checks workspace membership. Delete notifications contain keys for rows previously observed by the subscription. This adapter targets Rerun's client, not arbitrary Supabase Realtime consumers.
- Engine files remain in Olares app data. Supabase Storage objects, the private database, engine files and installation secrets must be backed up together.
