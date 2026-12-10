FROM harveyff/rerun-web:0.34.2-olares4.1@sha256:7601d113425531e2cbf02da012a4cbd3707b9ba13abd86de495bbea78d2e0e34
USER root
WORKDIR /opt/rerun
COPY isolation/package*.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY private-database.mjs isolation/*.mjs ./
WORKDIR /app/apps/ui
USER node
