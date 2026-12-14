# Minecraft Hosting Platform

A Minecraft server hosting & management panel for selling servers from your own ZimaOS box. It has a visual storefront, wallet-only billing (no card processing), live slot/RAM capacity, a full server control panel for customers, and a drag-and-drop admin panel.

**Stack:** Next.js 15 (App Router) · TypeScript · Tailwind CSS 4 · Prisma 6 + PostgreSQL 16 · Auth.js v5 (Google, Apple, email/password) · @dnd-kit · Docker

➡️ **Deploying on ZimaOS? Start with [`ZIMAOS_DEPLOY.md`](./ZIMAOS_DEPLOY.md).**

Every push to `main` runs the typecheck and unit tests, then publishes a multi-arch (amd64/arm64) image to `ghcr.io/jalqahtani123/mc-hosting-web` (`.github/workflows/docker.yml`).

## Features

**Storefront & checkout**
- Homepage built from 8 reorderable sections, edited in a live split-screen builder (`/admin/appearance`)
- Live capacity badge (`4 / 10 Server Slots Open • 14 GB RAM Available`); plans that don't fit are disabled and an *Out of Stock / Waitlist* state is shown
- Pre-built plans, or custom sliders for RAM (capped at free RAM), vCPU, NVMe, MySQL databases and backups, with live pricing
- Java & Bedrock; Vanilla, Paper, Purpur, Velocity, Forge, Fabric, NeoForge (1.8.9 → 1.21.11); 1-click presets
- Free shared `IP:port` or a paid custom subdomain with live availability check
- Promo codes (% or fixed); payment from the account wallet only, with an *Insufficient Balance — Open Top-Up Ticket* flow

**Customer dashboard** (`/dashboard`)
- Draggable widgets (wallet, resources, quick console, tickets) and server cards in collapsible groups
- 3-column server control panel:
  - **Header:** live status, uptime, a copyable IP and a Java runtime picker.
  - **Left:** a server switcher, `Ctrl+K` tool search and the tool list.
  - **Center:** the console (Terminal / Lite views, search, warning/error filters, quick commands) and live CPU/RAM/disk/TPS/network graphs.
  - **Right:** players online, server info and shortcuts.
- Server tools: drag-and-drop files, Versions, World Manager (zip download/upload/reset), visual `server.properties`, MOTD Studio, Player Manager (whitelist/OPs/bans/kick), Server Icon, Plugins (Modrinth installs), Enable Bedrock / PE (GeyserMC + Floodgate), backups with drag-to-restore, schedules, sub-users and billing
- In-app notices (with email copies) and a 5-day unpaid grace period with a live deletion countdown, world download and a "hold my world backup" ticket button
- Wallet ledger, top-up tickets, support desk, account settings

**Hosting spots & billing rules:** a strict customer-spot limit (for example 1/1 shows *Currently Full*) with a waitlist that's emailed when a spot opens, plus global and per-customer max-order and wallet caps, and a configurable grace period followed by automatic deletion that frees the spot.

**Admin panel** (`/admin`)
- Command center: live capacity control plus draggable KPI cards (layout saved per admin)
- Plan studio: drag plans to reorder, drag features within and between plans, inline editing, paid add-ons
- Server board: table, user-ownership kanban (drag to reassign) and node kanban (drag to migrate); add-existing-server modal and CSV/JSON bulk import
- Preset builder: drag plugins, mods and config snippets into 1-click bundles
- Users & wallets: search and filters, plus a slide-over drawer with +/− credit, ledger, role, status, password reset and profile
- Operations: nodes, promo codes, Discord webhooks (including billing alerts); support & top-up desk with URGENT world-backup holds and one-click archives; full audit log
- Crafty Controller monitor (staff & admin only): live fleet status, power controls, and linking Crafty servers to customers or marking them staff-only (a simulated fleet is shown until `CRAFTY_URL` is set)

**Provisioner** (`src/lib/provisioner.ts`): `mock` · `docker` (itzg/minecraft-server over the Docker Engine API) · `pterodactyl` (Pterodactyl/Pelican). Imported servers can also be marked `EXTERNAL`.

## Local development

```bash
cp .env.example .env           # set DATABASE_URL, AUTH_SECRET, PROVISIONER_MODE=mock, SEED_DEMO=true
npm install
npx prisma migrate deploy
npx prisma db seed             # default node, QAR plans, presets, admin + demo users
npm run dev                    # http://localhost:3000
```

| Account | Password | Notes |
| --- | --- | --- |
| `admin@example.com` | `ChangeMe123!` | or `ADMIN_EMAIL` / `ADMIN_PASSWORD` |
| `player@example.com` | `Player123!` | only with `SEED_DEMO=true` (100 QAR wallet, sample servers) |
| `staff@example.com` | `Staff123!` | only with `SEED_DEMO=true` |

Promo codes in the seed: `LAUNCH20` (20%) and `WELCOME10` (10 QAR off).

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` / `npm run build` / `npm start` | Next.js |
| `npm test` | Vitest unit tests (pricing, capacity, cron, properties, CSV, Docker spec) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run db:deploy` / `npm run db:seed` | Prisma migrations / seed |
| `npm run apple-secret -- --team … --key … --client … --p8 …` | Generate `APPLE_SECRET` |
| `docker compose up -d` | Full stack (web on port 3080 + Postgres) using the published `ghcr.io/jalqahtani123/mc-hosting-web:latest` image |
| `docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build` | Same, but builds the image from your checkout |

## Project layout

```
prisma/               schema.prisma, migrations, seed.ts
src/auth.ts           Auth.js (Prisma adapter, Google, Apple, credentials)
src/middleware.ts     Route protection & RBAC (USER / STAFF / ADMIN)
src/actions/          Server actions (each re-checks role & permissions)
src/app/              Storefront, auth pages, /dashboard, /admin, /api
src/components/       UI (storefront, order wizard, dashboard, server control center, admin)
src/lib/              Provisioner adapters, capacity, pricing, wallet, cron, files, backups, scheduler, audit
tests/                Unit tests
```

### Notes

- Money is stored as integer minor units (1 QAR = 100 dirhams), and debits are atomic so a wallet can never go negative.
- Schedules run in Qatar time (UTC+3) through an in-process scheduler (`src/instrumentation.ts`). It also auto-renews servers from the wallet and suspends them when the balance is too low.
- Every wallet change, user edit, password reset, reassignment, suspension and settings/capacity change is written to `AuditLog`.
