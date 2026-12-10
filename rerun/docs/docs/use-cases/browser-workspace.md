---
outline: [2, 3]
description: Set up a private Browser Workspace on Olares, sign in with an email code, and open your first workspace with its browser engine.
head:
  - - meta
    - name: keywords
      content: "Olares, Browser Workspace, Rerun, Supabase, email sign-in, browser engine"
app_version: "0.1.7"
doc_version: "1.0"
doc_updated: "2026-12-10"
---

# Open your first Browser Workspace on Olares

Browser Workspace is based on Rerun. It pairs an AI coworker with a browser and persistent files. This guide takes you from an empty local Supabase project to your first signed-in workspace.

## Learning objectives

- Install Browser Workspace with its local database and email sign-in service.
- Sign in and open the workspace attached to your browser engine.

## Prepare email sign-in

Use an **amd64** Olares device and configure outgoing email (SMTP) for the current Olares user. Browser Workspace uses this sender to deliver sign-in codes. Supabase keeps its own email templates.

Use the existing local **Supabase** Market app (0.0.15 or later) under the same user. Start with an empty project, or reuse one already initialized for Browser Workspace. Use a project reserved for this app because its upstream migrations create objects in the public schema, authentication and storage.

## Install and sign in

1. As an administrator, open **Browser Workspace** in **Market** and click **Install**. Enter the project's **anon** key in `SUPABASE_PUBLISHABLE_KEY` and its **service_role** key in `SUPABASE_SECRET_KEY` (server only). The keys are needed once during setup. The app discovers the local Supabase address and prepares the database. Wait until it is running.
2. Open **Browser Workspace** from the Olares desktop. The application’s sign-in page uses the upstream Rerun name. Enter your email address and select **Continue with email**.
3. Open the sign-in email and enter its six-digit code on the same page. If the email has not arrived, check your spam folder and the outgoing email settings of your Olares user.

## Open your workspace

Follow the welcome screens. The first workspace includes one browser engine. When the engine is ready, enter the workspace. On a fresh installation, the workspace is named **My workspace**. You can close the tab and return through the Olares desktop to continue in the same workspace.

Connect a model provider before asking the coworker to run AI tasks. Supabase stores the account and workspace records, and the engine stores workspace files in application data. When moving or backing up the installation, preserve both applications’ data and the Rerun application secrets.
