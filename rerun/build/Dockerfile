# The web app of Rerun with the Olares runtime scripts.
# Build from the upstream checkout root after copying mail/, isolation/, configure.mjs and private-database.mjs into it.
# The NEXT_PUBLIC_* values are read by the browser bundle, so they are baked in at build time.
FROM node:22-bookworm-slim AS base
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /app

FROM base AS mail
WORKDIR /mail
COPY mail/package*.json ./
RUN npm ci --omit=dev --ignore-scripts

FROM base AS isolation
WORKDIR /opt/rerun
COPY isolation/package*.json ./
RUN npm ci --omit=dev --ignore-scripts

FROM base AS build
ARG NEXT_PUBLIC_APP_URL=https://rerun-app.invalid
ARG NEXT_PUBLIC_SUPABASE_URL=https://rerun-db.invalid
ARG NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=rerun_public_key_at_install
ARG NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN
ARG NEXT_PUBLIC_ADMIN_EMAILS
ARG NEXT_PUBLIC_OAUTH_PROVIDERS
ARG NEXT_PUBLIC_TURNSTILE_SITE_KEY
ARG NEXT_PUBLIC_HCAPTCHA_SITE_KEY
ENV NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL \
    NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL \
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY \
    NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN=$NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN \
    NEXT_PUBLIC_ADMIN_EMAILS=$NEXT_PUBLIC_ADMIN_EMAILS \
    NEXT_PUBLIC_OAUTH_PROVIDERS=$NEXT_PUBLIC_OAUTH_PROVIDERS \
    NEXT_PUBLIC_TURNSTILE_SITE_KEY=$NEXT_PUBLIC_TURNSTILE_SITE_KEY \
    NEXT_PUBLIC_HCAPTCHA_SITE_KEY=$NEXT_PUBLIC_HCAPTCHA_SITE_KEY \
    NEXT_TELEMETRY_DISABLED=1
COPY . .
RUN --mount=type=cache,id=rerun-pnpm-store,target=/pnpm-store \
    pnpm install --frozen-lockfile --store-dir /pnpm-store --filter rerun... --filter @rerun/contracts
COPY --from=mail /mail/node_modules/nodemailer /app/apps/ui/node_modules/nodemailer
RUN --mount=type=cache,id=rerun-ui-next-cache,target=/app/apps/ui/.next/cache \
    pnpm --filter @rerun/contracts build && NEXT_PRIVATE_STANDALONE=1 pnpm --filter rerun build

FROM node:22-bookworm-slim
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=build --chown=node:node /app/apps/ui/.next/standalone/ ./
COPY --from=build --chown=node:node /app/apps/ui/.next/static/ ./apps/ui/.next/static/
COPY --from=build --chown=node:node /app/apps/ui/public/ ./apps/ui/public/
COPY --from=mail /mail/node_modules/nodemailer ./apps/ui/node_modules/nodemailer
COPY configure.mjs ./apps/ui/
COPY supabase/migrations ./apps/ui/supabase/migrations
COPY supabase/seed.sql ./apps/ui/supabase/seed.sql
COPY --from=isolation /opt/rerun /opt/rerun
COPY private-database.mjs isolation/*.mjs /opt/rerun/
WORKDIR /app/apps/ui
USER node
EXPOSE 3000
CMD ["node", "server.js"]
