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

The default pool mapping is TCP 45432 on the Olares node. A chart maintainer testing an instance with a different mapped port can set `sessionPoolPort`. Chart 0.1.14 can upgrade the original 0.1.7 dedicated-project layout in place. Helm detects the old Rerun Secret, checks the supplied service key against the original and retains the installation marker across retries. Existing isolated installations skip the legacy import.

### Legacy import

The initializer verifies the pinned upstream migration history and seed in the source. It reads only application tables present in the new Rerun schema, selects email identities through the legacy Rerun profile, and preserves user IDs, workspace IDs, sealed application records and sequence positions. Passwords, active sessions, pending actions and unrelated Auth users are excluded. Verified MFA, SSO, anonymous, phone and non-email identities require review. The original email receives a fresh sign-in code after cutover.

The importer stages rows in the destination connection and verifies row counts and content digests against the source and the restored database. Business records and the completion marker commit in one destination transaction. On repeat startup it recognizes that marker. The source project remains available for recovery. Keep legacy Rerun writers quiescent during the copy.

The installer copies supported Rerun Storage objects into registered installation-specific buckets and checks the SHA-256 of each source and destination object. It checks bucket visibility and verifies a workspace or user namespace or a persisted asset reference. Review ambiguous objects before upgrading. The engine data path stays in place. The upgrade preserves the existing engine and application sealing secrets.

### Recover an interrupted ownership check

For a 0.1.7 upgrade blocked by `Cannot attribute an object`, record the failing bucket and keep the original project, Rerun app data and Secrets. In the tested upload-source Market flow, cancel stopped the release and resume retried the failed chart. The 0.1.12 administrator recovery chart restores the pinned 0.1.7 runtime on that same release. The retry target is 0.1.14. Ordinary installs and successful upgrades go directly to 0.1.14.

From a checkout containing commit `0c9166a146d18263349fb3d1a799a4b1b08d9ed0`, run `python rerun/build/recovery/package.py rerun-0.1.12-recovery.tgz`. The default session pool port is 45432. For a custom mapping, pass the original port with `--pool-port`. Upload this administrator package to the same Market upload source and apply it to the stopped installation. Resume it. The recovery package preserves the existing installer and engine credentials. Its read-only startup check connects as the installation owner and requires the expected database, no completed import, no private users or workspaces, and no mapped file buckets. A failed check requires investigation. Keep the private destination and its keys intact.

Use the original email and entrance to verify the workspace and a known file. Review ambiguous objects with their owners. Move a confirmed Rerun file to the appropriate legacy workspace directory and check its checksum. Quiesce legacy writers, upload the normal 0.1.14 package, and upgrade the same installation. Check its workspace, file contents, private access and the completion marker before reopening for writes. This recovery procedure was tested for file attribution failure before any storage mapping was created.

### Resume a partially copied legacy import

For an interrupted copy, leave the source quiescent and retain the same release, installer Secret, database and Storage buckets. Wait for Market cancellation to reach **Stopped**, upgrade the same release to 0.1.14 and start it. The installer reads the reserved physical bucket ID from the private registry and looks up each destination object before copying. It verifies SHA-256 for existing and newly copied objects; a differing destination stops the import without overwriting the object. The completion record is written with the database rows after all checks pass.

For new reservations, 0.1.14 persists the chosen physical name before requesting bucket creation. If the importer stops before the Storage response, a retry can use that same reservation. A registered bucket from a 0.1.13 partial copy can also be reused. This procedure does not identify or remove previously unregistered buckets on older releases. Never infer ownership from a bucket name when investigating those separately.

The populated-instance acceptance test canceled the 0.1.13 import after Storage acknowledged the first of three object copies. Before retry, the original objects were readable, the new registry had one bucket, and the completion table was empty. After Market upgrade to 0.1.14 the first object retained its bucket, path, object ID and version. Exactly two new physical buckets existed across the instance, matching the two mappings. All three objects matched their source bytes and the private object rejected public access.

## Runtime access

- Rerun runs a private Auth endpoint and a PostgREST endpoint against its own database on the existing PostgreSQL server. The Web server sends the six-digit sign-in email through the Olares user's SMTP service. The browser receives the Rerun public key. Both original project keys remain server-side.
- Files use the existing Supabase Storage service. A Rerun-side adapter maps supported logical buckets to installation-specific physical names. The adapter accepts writes with the private Rerun service token and forwards them using the server-only shared Storage service key. Public and signed downloads use the shared anon key. The mapping is recorded in the private database.
- For this pinned Web client, the realtime endpoint supports its PostgreSQL change subscriptions, private workspace cursor broadcasts and presence messages. It consumes notifications from the Rerun database and reads rows through PostgREST with the subscriber's access token. Cursor delivery checks workspace membership. Delete notifications contain keys for rows previously observed by the subscription. This adapter targets Rerun's client, not arbitrary Supabase Realtime consumers.
- Engine files remain in Olares app data. Supabase Storage objects, the private database, engine files and installation secrets must be backed up together.
