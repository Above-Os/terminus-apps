---
outline: [2, 3]
description: Set up a private Browser Workspace on Olares, sign in with an email code, and open your first workspace with its browser engine.
head:
  - - meta
    - name: keywords
      content: "Olares, Browser Workspace, Rerun, Supabase, email sign-in, browser engine"
app_version: "0.1.5"
doc_version: "1.0"
doc_updated: "2026-12-10"
---

# Open your first Browser Workspace on Olares

Browser Workspace is based on Rerun. It pairs an AI coworker with a browser and persistent files. This guide takes you from an empty local Supabase project to your first signed-in workspace.

## Learning objectives

- Install Browser Workspace with its local database and email sign-in service.
- Sign in and open the workspace attached to your browser engine.

## Prepare email sign-in

Use an **amd64** Olares device and an email inbox you can open. Configure outgoing email (SMTP) for your Olares user before installing Supabase. Supabase uses this configuration to send sign-in codes.

In **Market**, install **Supabase** 0.0.20 or later under the same Olares user. Dedicate the instance to Browser Workspace and wait for it to start. Browser Workspace creates its tables and storage buckets in this instance on first launch.

## Install and sign in

1. In **Market**, open **Browser Workspace** and click **Install**. Wait until it is running. The installer connects to local Supabase and prepares the database automatically.
2. Open **Browser Workspace** from the Olares desktop. The application’s sign-in page uses the upstream Rerun name. Enter your email address and select **Continue with email**.
3. Open the sign-in email and enter its six-digit code on the same page. If the email has not arrived, check your spam folder and the outgoing email configuration used by Supabase.

## Open your workspace

Follow the welcome screens. The first workspace includes one browser engine. When the engine is ready, enter the workspace. On a fresh installation, the workspace is named **My workspace**. You can close the tab and return through the Olares desktop to continue in the same workspace.

Connect a model provider before asking the coworker to run AI tasks. Supabase stores the account and workspace records, and the engine stores workspace files in application data. When moving or backing up the installation, preserve both applications’ data and the Rerun application secrets.
