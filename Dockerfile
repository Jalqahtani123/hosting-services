# syntax=docker/dockerfile:1.7
# ───────────────────────── Minecraft Hosting Platform — ZimaOS image ─────────────────────────
# Multi-stage build: deps → builder (Next.js standalone + compiled seed) → prisma CLI → slim runtime.

ARG NODE_VERSION=22-alpine

FROM node:${NODE_VERSION} AS base
RUN apk add --no-cache libc6-compat openssl
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# 1) Dependencies (cached unless the lockfile changes)
FROM base AS deps
COPY package.json package-lock.json ./
COPY prisma/schema.prisma ./prisma/schema.prisma
RUN npm ci --ignore-scripts && npx prisma generate

# 2) Build the app + compile the seed script to plain JS
FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx prisma generate \
 && npx next build \
 && npx esbuild prisma/seed.ts --bundle --platform=node --target=node22 --format=cjs \
      --external:@prisma/client --external:bcryptjs --outfile=prisma/seed.js

# 3) Standalone Prisma CLI for `migrate deploy` at startup (keeps the runtime image small)
FROM base AS prisma-cli
WORKDIR /opt/prisma-cli
RUN npm init -y >/dev/null && npm install --omit=dev --no-audit --no-fund prisma@6.19.3

# 4) Runtime
FROM node:${NODE_VERSION} AS runner
RUN apk add --no-cache libc6-compat openssl su-exec tar zip unzip tzdata
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    TZ=Asia/Qatar

COPY --from=prisma-cli /opt/prisma-cli /opt/prisma-cli
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public
COPY --from=builder --chown=node:node /app/prisma/schema.prisma /app/prisma/seed.js ./prisma/
COPY --from=builder --chown=node:node /app/prisma/migrations ./prisma/migrations
COPY --chown=node:node .env.example /app/.env.example
COPY --chmod=0755 docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh

RUN mkdir -p /DATA/AppData/driftpvp-servers /DATA/AppData/mc-hosting/backups /DATA/AppData/mc-hosting/uploads && chown -R node:node /DATA/AppData

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health >/dev/null || exit 1

# The entrypoint starts as root only to fix volume / docker.sock permissions, then drops to `node` (uid 1000).
ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["node", "server.js"]
