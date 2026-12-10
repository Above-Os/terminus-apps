---
outline: [2, 3]
description: Set up a private Browser Workspace on Olares, sign in with an email code, and open your first workspace with its browser engine.
head:
  - - meta
    - name: keywords
      content: "Olares, Browser Workspace, Rerun, Supabase, email sign-in, browser engine"
app_version: "0.1.14"
doc_version: "1.4"
doc_updated: "2026-12-10"
---

# Open your first Browser Workspace on Olares

Browser Workspace is based on Rerun. It pairs an AI coworker with a browser and persistent files. You can install it on the same local Supabase instance that your other Olares apps already use.

## Learning objectives

- Install Browser Workspace with its local database and email sign-in service.
- Sign in and open the workspace attached to your browser engine.

## Prepare email sign-in

Use an **amd64** Olares device and configure outgoing email (SMTP) for the current Olares user. Browser Workspace uses this sender to deliver sign-in codes. Supabase keeps its own email templates.

Use the existing local **Supabase** Market app (0.0.15 or later) under the same user. Keep the Supabase session pool available on its standard Olares port, 45432. The installer creates a separate database inside that instance. Browser Workspace has its own accounts and file buckets. You can use the same email address in another app and sign in to each independently.

## Upgrade an existing 0.1.7 workspace

1. Back up the existing Supabase project, Storage objects, Rerun engine data and Rerun secrets. Keep the original Supabase connection settings. Finish active work and pause any external writers to the old Rerun data during the upgrade.
2. In **Market**, open your installed **Browser Workspace** and select **Upgrade** to 0.1.14. The installer copies Rerun records and files into the isolated layout and verifies them before starting the Web app. The original project and objects remain in place.
3. Open Browser Workspace and sign in with a new code sent to your original email address. Open the same workspace and check a file you saved before the upgrade. Future changes go to the isolated workspace.

The automatic path supports email accounts with a Rerun profile. It stops for accounts with verified MFA, phone or external sign-in identities, or when it cannot establish file ownership. Keep the original installation and data if the import stops for review.

### Recover from a file ownership error

If the import log says `Cannot attribute an object`, keep the original installation, credentials and data. On the tested Market version, **Cancel upgrade** stopped the app. Starting it again retried the same migration.

1. Ask your administrator for the Rerun **0.1.12 recovery chart**. In Market, cancel the stalled upgrade, apply the recovery chart to the same installation through its upload source, then start the app. This package serves the original 0.1.7 Web app only after checking that the private destination has no committed import, users, workspaces or file mappings.
2. Open the same entrance, sign in with a new email code and open a known file. Check the ambiguous object's provenance. If it belongs to a Rerun workspace, move it into that workspace's original ID directory and verify its contents. If the owner is still unknown, keep the object in place and investigate.
3. Pause workspace edits. Use Market to upgrade the same installation to **0.1.14** with the same Supabase credentials. Once it is running, open the original workspace and check both public and private files. A completed import is recorded so later starts can skip it.

### Resume after some files have been copied

Keep the original workspace idle and retain the installation, its secrets, and both sets of files. The 0.1.12 recovery package requires an empty destination and cannot start once a file bucket has been mapped.

1. If the earlier upgrade is still in progress, cancel it in **Market** and wait until the app shows **Stopped**. Upgrade that same installation to **0.1.14** using the same Supabase project. If Market leaves the upgraded app stopped, select **Start**.
2. Rerun reuses each registered destination bucket, verifies previously copied files against their originals, and copies missing files. If it reports a checksum mismatch, keep both versions for investigation. The importer stops before replacing the destination file.
3. When Market shows **Running**, open the original workspace and check a public file and a private file. The original Storage objects remain in the source project.

## Install and sign in

1. As an administrator, open **Browser Workspace** in **Market** and click **Install**. Enter the project's **anon** key in `SUPABASE_PUBLISHABLE_KEY` and its **service_role** key in `SUPABASE_SECRET_KEY` (server only). Both project keys stay on the server. Enter them once. The installer discovers Supabase and runs the database migrations automatically. Wait until it is running.
2. Open **Browser Workspace** from the Olares desktop. The application’s sign-in page uses the upstream Rerun name. Enter your email address and select **Continue with email**.
3. Open the sign-in email and enter its six-digit code on the same page. If the email has not arrived, check your spam folder and the outgoing email settings of your Olares user.

## Open your workspace

Follow the welcome screens. The first workspace includes one browser engine. When the engine is ready, enter the workspace. On a fresh installation, the workspace is named **My workspace**. You can close the tab and return through the Olares desktop to continue in the same workspace.

Connect a model provider before asking the coworker to run AI tasks. Supabase stores the app’s database and file buckets. The browser engine keeps its own files in Olares app data. Use the Market upgrade action to retain your workspace. For a backup, include the database, Supabase Storage, engine data and Rerun installation secrets.
