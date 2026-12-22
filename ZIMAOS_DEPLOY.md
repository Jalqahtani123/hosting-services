# Deploying on ZimaOS

This guide takes you from a fresh ZimaOS box to a public panel at `https://panel.yourdomain` with real Minecraft servers running on the same machine.

| What | Where |
| --- | --- |
| Web panel | `http://<zimaos-ip>:3084` (`3084:3000`; the container listens on 3000) |
| Database | `postgres:16-alpine`, data in `/DATA/AppData/mc-hosting/postgres` |
| Minecraft server folders | `/DATA/AppData/driftpvp-servers/customer_<name>/` (archived: `_archived/customer_<name>_<date>/`) |
| Backups | `/DATA/AppData/mc-hosting/backups/<server-id>` |
| Customer Minecraft ports | `25600–25699/tcp` (Java) · `19160–19259/udp` (Bedrock) — everything below is reserved for your own network |

---

## 1. Requirements

- ZimaOS 1.2 or newer with SSH access to the box
- About 1 GB RAM for the panel and database, plus whatever RAM you want to sell (the seed assumes a 24 GB pool and 10 slots)
- A domain on Cloudflare if you want HTTPS through a Cloudflare Tunnel (optional)

## 2. Get the app onto ZimaOS

The panel image is built by GitHub Actions (`.github/workflows/docker.yml`) on every push to `main` and published as:

```
ghcr.io/jalqahtani123/mc-hosting-web:latest      # newest build
ghcr.io/jalqahtani123/mc-hosting-web:sha-<short> # a specific commit, for pinning / rollbacks
```

It is built for `amd64` (ZimaBoard, ZimaCube, most PCs) and `arm64`. `docker-compose.yml` uses it by default, so ZimaOS only has to pull it. No build is needed on the box.

> **Can ZimaOS pull it?** New ghcr.io packages are often private at first (always when the repository is private). Check the package's visibility after the first build, then either make it public (GitHub → your profile → **Packages** → `mc-hosting-web` → **Package settings** → **Change visibility**), or let ZimaOS pull it with a token that has the `read:packages` scope:
> `echo <TOKEN> | docker login ghcr.io -u <github-username> --password-stdin`

To run your own fork's image, set `WEB_IMAGE=ghcr.io/<your-username>/mc-hosting-web:latest`.

Then choose **one** of the following.

**A. ZimaOS App Store import (recommended, shows up as a normal app)**

1. Open the ZimaOS dashboard → **App Store** → **⊕ Custom Install** (top right) → **Import**.
2. Paste the contents of `docker-compose.yml` (or upload the file) and click **Submit**.
3. In the app settings, fill in the environment variables from step 3 below, then click **Install**.

**B. Command line**

```bash
ssh <user>@<zimaos-ip>
sudo -i
mkdir -p /DATA/AppData/mc-hosting/app && cd /DATA/AppData/mc-hosting/app
# copy docker-compose.yml and .env.example here (from the repo or the release zip)
cp .env.example .env && nano .env     # fill in the values from step 3
docker compose pull
docker compose up -d
docker compose logs -f mc-host-web    # watch the first start
```

**C. Build the image yourself** (no GitHub Actions, or local code changes)

```bash
cd /DATA/AppData/mc-hosting/app      # full checkout of the repository
docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build
```

On every start the container automatically:

1. waits for Postgres (`pg_isready` healthcheck),
2. runs `prisma migrate deploy`,
3. runs the idempotent production seed: site settings, the *ZimaOS Local* node, the build-your-own plan formula, the network showcase, the Preset Store catalog and — only when no ADMIN exists — your **owner account** (see below). It never creates demo customers, servers, tickets or wallet entries.

## 3. Environment variables

Set these before the first start. Everything else in `.env.example` is optional.

| Variable | Value |
| --- | --- |
| `AUTH_SECRET` | Random string: `openssl rand -base64 32` |
| `POSTGRES_PASSWORD` | A strong database password |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | *Optional.* Owner login created on first start. There is **no default password**: leave `ADMIN_PASSWORD` empty and a strong random one is generated and printed **once** in the container log (a boxed `OWNER ACCOUNT CREATED` block; read it with `docker logs mc-host-web`). Change it right away in **Dashboard → Account**. `ADMIN_EMAIL` empty = `owner@<DOMAIN_SUFFIX>`. |
| `AUTH_URL` | *Optional.* Public URL such as `https://servers.driftpvp.fun`, used only for links in emails and notices. Redirects always stay on the host the browser used (see below). Never set it to `localhost`. |
| `AUTH_TRUST_HOST` | `true` (already set in the compose file; required behind Cloudflare Tunnel) |
| `PUBLIC_IP` | The public IPv4 players connect to (your router's WAN IP). Defaults to `130.94.60.160`. On every boot the "ZimaOS Local" node is repaired to this value when it is empty, `127.0.0.1` or the old `204.40.203.20`; an IP you chose yourself in Admin → Operations is never overwritten. |
| `DOMAIN_SUFFIX` | Domain for customer subdomains, e.g. `driftpvp.fun` |
| `PORT_RANGE_START` / `PORT_RANGE_END` | Customer Java pool, default `25600`–`25699`. Each paid server gets the lowest port that is free in the database, in Crafty and in Docker. |
| `BEDROCK_PORT_RANGE_START` / `BEDROCK_PORT_RANGE_END` | Customer Bedrock/Geyser UDP pool, default `19160`–`19259` (Java `25600` ↔ Bedrock `19160`, `25601` ↔ `19161`, …) |
| `PROVISIONER_MODE` | `docker` (default): every paid order starts a standalone container in its own folder — see section 6. Crafty is optional and only feeds the owner-network view (section 9) |

> **Minimal `.env`.** `docker-compose.yml` reads a single `.env` file (copy `.env.example`). It holds only: `POSTGRES_PASSWORD`, `AUTH_SECRET`, `AUTH_URL`, `PUBLIC_IP`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `FALLBACK_ADMIN_PASSWORD`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ZONE_ID`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, the four SkipCash keys plus `SKIPCASH_API_URL`, and `SEED_DEMO`. `DATABASE_URL` is built from `POSTGRES_PASSWORD`; `AUTH_TRUST_HOST`, `DOMAIN_SUFFIX=driftpvp.fun`, `DOWNTIME_GRACE_HOURS=6`, `DOWNTIME_OUTAGE_MINUTES=5`, `TZ=Asia/Qatar` and the data folders under `/DATA/AppData` are built in. Optional extras (Crafty, OAuth, SMTP, S3, SFTP) still work when you add their variables to `.env`.
>
> **Sandbox / Test Mode.** A `sk_test_` Stripe key, a `SKIPCASH_API_URL` containing `skipcashtest`, or `DEMO_MODE=true` shows a "Sandbox / Test Mode" badge in Admin → Operations and in the Add funds window. `SEED_DEMO=true` adds starter plans on boot when the database has none; it never touches users, wallets or servers.

> **One persistent `.env`.** On first boot the panel copies the bundled `.env.example` to `/DATA/AppData/mc-hosting/.env` (when it does not exist yet) and loads it on every start; edit that file and restart `mc-host-web` (and `mc-host-fallback` for `FALLBACK_ADMIN_PASSWORD`). Placeholder passwords and keys from the template are ignored (a strong owner password is generated and printed once; the fallback panel stays locked until you set a real password). `DATABASE_URL` is built from `POSTGRES_PASSWORD`; `AUTH_SECRET` is generated and stored if left as the placeholder; `PROVISIONER_MODE=docker`, `AUTH_TRUST_HOST`, `DOMAIN_SUFFIX=driftpvp.fun`, `DOWNTIME_GRACE_HOURS=6`, `DOWNTIME_OUTAGE_MINUTES=5`, `TZ=Asia/Qatar` and the data folders under `/DATA/AppData` are built in. Optional extras (Crafty, OAuth, SMTP, S3, SFTP) still work when you add their variables to that file.
>
> **Demo Mode.** `DEMO_MODE=true` (alias `SEED_DEMO`), a `sk_test_` Stripe key or a `skipcashtest` SkipCash URL shows "Sandbox / Demo Mode — Test Payments Active" in Admin → Operations and the Add funds window and adds starter plans (tagged as demo) when there are none. Turn it off with **Admin → Operations → Disable Demo Mode & Clean Up** or `DEMO_MODE=false`: only the tagged demo plans are removed (plans a customer server uses are kept); accounts, wallet transactions and servers are never touched.

Every integration below is **optional**. When its variables are empty the feature switches itself off and the panel says so ("DNS not automated", the card tab hidden, …). **Admin → Operations** shows a green/grey badge for each one.

| Feature | Variables | Section |
| --- | --- | --- |
| Automatic DNS (A + SRV per subdomain) | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ZONE_ID` | 5 |
| Instant Discord alert for manual (bank transfer / Discord ticket) top-up requests | `DISCORD_TOPUP_WEBHOOK_URL` (a Discord channel webhook URL; leave unset to skip) | - |
| Discord login + "Client" role | `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_BOT_TOKEN`, `DISCORD_GUILD_ID`, `DISCORD_CLIENT_ROLE_ID` | 7, 13 |
| Online wallet payments (Apple Pay / Google Pay / cards via Stripe; NAPS / Visa / Mastercard via SkipCash) | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `SKIPCASH_CLIENT_ID`, `SKIPCASH_KEY_ID`, `SKIPCASH_KEY_SECRET`, `SKIPCASH_WEBHOOK_SECRET` | 11 |
| Off-site backups to S3 / Cloudflare R2 | `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_PREFIX` | 12 |
| Built-in SFTP | `SFTP_ENABLED` (default on), `SFTP_PORT`, `SFTP_PUBLIC_HOST`, `SFTP_PUBLIC_PORT` | 10 |
| Password-reset email | `SMTP_*` | 7 |

> **Clean slate.** The container seed is idempotent and creates only your owner account (when no ADMIN exists), the *ZimaOS Local* node, the plan formula (5 QAR / GB), the five official network modes and the Preset Store catalog. It never creates demo customers, servers, tickets or wallet entries. Upgrading from an older version that seeded demo data? Use **Admin → Operations → Clean slate: purge demo / test data** (type `PURGE`); it removes only the old demo accounts (`player@example.com`, `staff@example.com`) and what they own. Test fixtures live in `prisma/seed-test.ts` and are only used by the automated browser tests.

**One panel, several addresses.** The panel works at the same time on the LAN (`http://192.168.100.236:3084`) and through the tunnel (`https://servers.driftpvp.fun`). Every redirect, including login, logout, 2FA, OAuth callbacks, Stripe return links and server actions, is built from the request's `X-Forwarded-Proto` / `X-Forwarded-Host` (or `Host`) headers, so a visitor never lands on another host or on the container's internal `localhost:3000`. For OAuth, register a redirect URI for each host you sign in from (for example `https://servers.driftpvp.fun/api/auth/callback/discord`). Google only accepts HTTPS or localhost redirect URIs, so use the tunnel domain for Google sign-in.

## 4. First login

1. Open `http://<zimaos-ip>:3084/login` and sign in with `ADMIN_EMAIL` / `ADMIN_PASSWORD`.
2. **Dashboard → Account**: change your password.
3. **Admin → Command center**: set **Max server slots**, **Max allocatable RAM** and the number of **hosting spots** you want to sell.
4. **Admin → Operations → Nodes**: check *ZimaOS Local* (public IP, ports `25600–25699`, backend `Docker`).
5. **Admin → Plans & pricing**: adjust the build-your-own formula (price per GB, min/max RAM, vCPU tiers, NVMe ratio).
6. **Admin → Network showcase**: set the player-count source of each official mode (link your Crafty server or `host:port`).
7. **Admin → Appearance**: set the brand name, colors, currency (QAR by default), Discord invite and your **top-up payment instructions**, then click **Publish**.

## 5. Cloudflare Tunnel (HTTPS for the panel)

1. Cloudflare dashboard → **Zero Trust** → **Networks** → **Tunnels** → **Create a tunnel** (Cloudflared). Name it e.g. `zimaos`.
2. Run the connector on ZimaOS. Either install **Cloudflared** from the ZimaOS App Store and paste the token, or:

   ```bash
   docker run -d --name cloudflared --restart unless-stopped --network host \
     cloudflare/cloudflared:latest tunnel --no-autoupdate run --token <YOUR_TOKEN>
   ```

3. In the tunnel → **Public Hostname** → **Add**:
   - Subdomain: `panel`, Domain: `driftpvp.fun`
   - Service: **HTTP** → `localhost:3084`
4. Optionally set `AUTH_URL=https://servers.driftpvp.fun` (used for email links) and restart the app. cloudflared passes the hostname and `X-Forwarded-Proto: https`, which the panel uses for every redirect.

> **`localhost` gotcha:** `localhost:3084` only works when cloudflared uses **host networking** (as in the command above). If your cloudflared container runs on a bridge network, use `http://<zimaos-lan-ip>:3084` as the service instead.

Cloudflare Tunnel only carries the **web panel**. Minecraft game traffic is raw TCP/UDP, so players connect straight to your public IP. On your router, forward these to the ZimaOS LAN IP:

| Ports | Protocol | What |
| --- | --- | --- |
| `25600–25699` (`PORT_RANGE_START`–`PORT_RANGE_END`) | TCP | Customer Java servers |
| `19160–19259` (`BEDROCK_PORT_RANGE_START`–`BEDROCK_PORT_RANGE_END`) | UDP | Customer Bedrock / Geyser players |
| your own ports below `25600` / `19160` (e.g. `25565`) | TCP/UDP | Your network: Velocity, Lobby, Practice, BoxPvP, Lifesteal |
| `2022` (`SFTP_PORT`) | TCP | Customer SFTP (FileZilla / WinSCP) |

Ports below the customer pool are **owner-reserved**: checkout, customer port switching and node migrations can never hand them out. **Admin → Port & server map** (also on Operations and the Crafty monitor) merges the database, Crafty Controller and Docker into one map with conflicts and the next free customer port, and has a **Re-scan ports now** button.

**Automatic DNS for customer subdomains (recommended).** Create a Cloudflare API token with **Zone → DNS → Edit** on your `DOMAIN_SUFFIX` zone, then set `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ZONE_ID` (Zone ID is on the zone's Overview page). From then on, every subdomain a customer buys gets:

- an `A` record `myserver.driftpvp.fun → <PUBLIC_IP>` (DNS-only / grey cloud, TTL 60), and
- an `SRV` record `_minecraft._tcp.myserver.driftpvp.fun → 0 5 <port> myserver.driftpvp.fun`, so players type just `myserver.driftpvp.fun`.

Customers choose or rename their own `<name>.driftpvp.fun` in **Billing & Domain → Domain** (3–24 characters, `a-z 0-9 -`, reserved names blocked, unique, live availability check, 3 changes per 24 h per server). Saving marks DNS as *syncing* and updates the same A + SRV records in place, so the old name stops resolving. The header and **How to join** always show both the domain and `130.94.60.160:<port>` with copy buttons, and **Test connection** checks TCP reachability, DNS (A + SRV), MOTD, players and version of that one server.

Records are updated when the subdomain, IP or port changes (including node migrations), and removed when the server is deleted. The server header shows **Live • DNS Active** once both records exist. If Cloudflare refuses a change, the badge turns red with the reason, and Admin/Staff get a **Re-sync DNS** button (also on the admin server board). Without a token, customers are told to use the numeric `IP:port`, which always works.

## 6. Server provisioner modes

**Customer servers run as standalone Docker containers, outside Crafty.** Crafty Controller (`:8443`) stays strictly for your own network (Velocity, Lobby, Practice, BoxPvP, Lifesteal) and is shown read-only on Admin → Network and Admin → Crafty. `CRAFTY_*` variables are optional.

**Folders.** Each server gets a permanent, human-readable folder built from the name the customer chose at checkout (lowercase letters, numbers and underscores, 3–24 characters):

```
/DATA/AppData/driftpvp-servers/
  customer_my_survival/        ← container driftpvp_customer_my_survival, Java port 25600–25699/tcp
  customer_bedrock_fun/        ← itzg/minecraft-bedrock-server, port 19160–19259/udp
  _archived/
    customer_old_world_2026-12-20/
```

The name, slug, folder and container name are locked after provisioning (customers can still edit the MOTD in `server.properties`). Servers created before this change keep their old id-based folders (`<server-id>`) and `mc-<server-id>` container names — the panel resolves both layouts.

**Docker socket and host paths.** The panel container needs `/var/run/docker.sock` mounted. Containers started through the socket resolve bind-mount sources on the **host**, so the compose file mounts `/DATA/AppData/driftpvp-servers` at the **same path** inside the panel (`SERVERS_DATA_DIR`) and on the host; only set `HOST_SERVERS_DIR` if the two ever differ. Orders stay paused (customers see a neutral message) while the Docker daemon is unreachable. **Upgrading an existing install:** servers created earlier live in `<old SERVERS_DATA_DIR>/<server-id>`; either move that folder's contents into `/DATA/AppData/driftpvp-servers` (keeping the `<server-id>` folder names), or keep `SERVERS_DATA_DIR`/`HOST_SERVERS_DIR` pointing at the old path (the `customer_<name>` folders of new servers are then created there).

**Archive, restore, purge (Admin → Servers, ADMIN only).** *Download Server ZIP* streams the whole folder. *Archive & Delete* (type the server name) stops and removes the container, frees the port, removes the Cloudflare A + SRV records and moves the folder to `_archived/customer_<name>_<YYYY-MM-DD>/`; the row stays as ARCHIVED so the owner and the name remain reserved. The *Archived* tab restores it (the folder returns to `customer_<name>/`, a fresh port is allocated, the container is recreated and DNS re-synced; an expired term comes back in a grace period) or purges it permanently. Deleting a customer account archives their folders the same way, so a mistake is recoverable.

| Mode | What happens on purchase |
| --- | --- |
| `docker` (default) | Every paid order starts a standalone container outside Crafty — see below. |
| `mock` | Automated tests only (simulated boot, console and telemetry). Never use it in production. |
| `crafty` | Legacy only: creates the customer server inside Crafty Controller. |
| `pterodactyl` | Creates servers on a Pterodactyl / Pelican panel through its Application API, and controls power, console, files and backups through the Client API. |

**Switching to Docker mode:**

1. Keep the `/var/run/docker.sock` volume in `docker-compose.yml`. The entrypoint detects the socket's group and grants the unprivileged `node` user (uid 1000, the same uid itzg uses) access to it.
2. Set `PROVISIONER_MODE=docker`, then restart the app.
3. In **Admin → Operations → Nodes**, set the local node's backend to **Docker**. Existing servers keep their backend; new orders use the node's backend.

The first order pulls `itzg/minecraft-server` (about 500 MB), so it takes a minute. Changing RAM, version or JVM flags marks the server "startup pending", and the container is re-created with the same files on the next start. If a container is deleted outside the panel, pressing **Start** re-creates it automatically.

**Pterodactyl / Pelican:**

- Set `PTERODACTYL_URL`, `PTERODACTYL_APP_KEY` (ptla_…), `PTERODACTYL_CLIENT_KEY` (ptlc_… of the user that owns the servers), `PTERODACTYL_OWNER_ID`, `PTERODACTYL_NEST_ID`, and either `PTERODACTYL_DEFAULT_EGG` or `PTERODACTYL_EGG_<SOFTWARE>`.
- Add a node in **Admin → Operations** with backend **Pterodactyl** and the panel's location ID.
- Existing panel servers can be linked with **Admin → Servers → Add existing server** (Pterodactyl ID + identifier).

## 7. OAuth sign-in (optional)

Buttons only appear when both variables of a provider are set.

**Google**

1. <https://console.cloud.google.com/apis/credentials> → **Create credentials → OAuth client ID** → *Web application*.
2. Authorized redirect URI: `https://servers.driftpvp.fun/api/auth/callback/google`
3. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

**Discord**

1. <https://discord.com/developers/applications> → **New Application** → **OAuth2**.
2. Add the redirect `https://servers.driftpvp.fun/api/auth/callback/discord`.
3. Set `DISCORD_CLIENT_ID` and `DISCORD_CLIENT_SECRET`. For the automatic **Client** role see section 13.

**Apple** (requires a paid Apple Developer account and HTTPS)

1. Create an **App ID** with *Sign in with Apple*, then a **Services ID** (e.g. `fun.driftpvp.web`). Under *Configure*, add the domain `servers.driftpvp.fun` and the return URL `https://servers.driftpvp.fun/api/auth/callback/apple`.
2. Create a **Key** with *Sign in with Apple* and download `AuthKey_XXXX.p8`.
3. Generate the secret (valid for 180 days, so set a reminder to renew it):

   ```bash
   node scripts/apple-secret.mjs --team <TEAM_ID> --key <KEY_ID> --client fun.driftpvp.web --p8 ./AuthKey_XXXX.p8
   ```

4. Set `APPLE_ID` (the Services ID) and `APPLE_SECRET` (the printed JWT).

**Password resets** are emailed when `SMTP_*` is configured. Without SMTP, the link is printed in the container log, and admins can generate and copy a reset link (or set a password) from **Admin → Users & wallets**.

## 8. Hosting spots, unpaid servers and the waitlist

**Strict hosting spots.** In **Admin → Command center → Hosting spots & billing rules**, set **Max active customer spots** (0–100). If you only have room for one customer, set it to `1`. When every spot is taken:

- the storefront shows **"Currently Full (1/1 Occupied)"** (just **"Currently Full"** when the limit is 0),
- every Order / Deploy button is disabled, and checkout re-checks this inside a locked database transaction, so two buyers can't grab the last spot at the same time,
- visitors can join the **waitlist**. When a spot frees up (a server is deleted or terminated, or you raise the limit), everyone waiting gets an email and your Discord gets a ping. You can also press **Notify now** in the waitlist card.

Staff-only servers (internal or test worlds) never use a customer spot. Toggle the eye icon in **Admin → Servers**, or use **Mark Staff Only** in the Crafty monitor.

**Spend limits.** You can also cap the **max order amount** and the **max wallet balance**, either globally (Command center) or per customer (**Users & wallets → user → Spend limits**). Customer top-ups (gateway, bank transfer, Discord ticket approvals), manual top-up logging and customer-to-customer transfers that would exceed the cap are refused with a clear message. The ADMIN's free direct credits (**Add free credit** on the Admin page, the wallet page and the user drawer) bypass the cap, up to an absolute ceiling of 10,000,000 per wallet, and are logged with `overCap` in the audit log.

**Unpaid servers: 5-day grace period.** When a server's paid month ends and the wallet can't renew it:

1. **Day 0:** the server is paused (`GRACE_PERIOD`). The customer gets a red dashboard banner, an in-app notice and an email: *"Payment overdue: You have 5 days remaining to renew or download your files before your server is permanently deleted."* Your Discord **Billing alerts** webhook is pinged. Server cards and the admin server board show a live countdown.
2. **During the grace period:** the customer can still download the world (.zip), use **Files** and **Backups**, renew from their wallet (which reactivates the server immediately), or press **Message Owners to Hold My World Backup**. That opens an **URGENT** World Backup Hold ticket in the support desk, where staff can press **Archive world now**.
3. **24 hours before the end:** a last-day reminder is sent.
4. **When the countdown ends:** the server is deleted and its spot is released to the waitlist. If a hold ticket is open, the files are archived first to `/DATA/AppData/mc-hosting/backups/archives/` (staff can download archives from the ticket). Otherwise the backups are deleted too, to free disk space.

The grace length is configurable (1–30 days). Admins can end a grace period early, for example after a cash payment, with **Unsuspend** in **Admin → Servers**. The lifecycle runs every 30 seconds inside the panel. You can also trigger it from outside:

```bash
curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://servers.driftpvp.fun/api/cron/lifecycle
```

## 9. Crafty Controller monitor (Admin & Staff)

Crafty is **optional** and only for your own network: customer orders never touch it. **Admin → Crafty monitor** shows every server on your Crafty Controller 4 install: running, stopped or crashed, live CPU and RAM, players, and Start / Stop / Restart / Kill controls. Customers never see this page; the route, the API and the actions all check for the STAFF or ADMIN role.

1. In Crafty: **Panel Config → API Keys → create a key** with access to your servers.
2. Set `CRAFTY_URL=https://<crafty-host>:8443` and `CRAFTY_API_TOKEN=<key>`. Crafty uses a self-signed certificate by default, so only on your own LAN also set `CRAFTY_INSECURE_TLS=true`.
3. Without these variables the page shows a setup card; customer orders are unaffected and no simulated servers are ever shown.

**Migrating customers:** press **Link to customer** on a Crafty server to attach it to a customer's account with a monthly price. They then see it in their dashboard with power controls and the live console, and it's billed from their wallet like any other server. Internal servers can be marked **Staff Only** so they stay hidden from the storefront and never use a hosting spot. **Unlink** removes the panel record only; the server keeps running in Crafty.

## 10. Server panel tools (for your customers)

The server page is a 3-column game panel:

- **Header:** server icon, a click-to-copy address, an uptime counter, a live status badge, power buttons and the **Java runtime** picker (Automatic, 25, 21, 17 or 8).
- **Left:** a server quick-switcher, `Ctrl+K` tool search, and every tool.
- **Center:** the live console (Terminal / Lite views, search, Warnings / Errors filters, quick-command pills) above live CPU, memory, disk, TPS and network graphs.
- **Right:** players online, server info and shortcuts.

**Joining.** Right after checkout the customer sees a **How to join** guide (Java + Bedrock steps, copyable `IP:port` / subdomain). It's also a button in the header.

**Crash & OOM watchdog.** If a server the customer left running crashes, the panel restarts it automatically (at most 3 times in 10 minutes, then it stays off and the owner is notified). Out-of-memory crashes are recognised from the log, and the console shows a **Crash diagnosis** banner with plain-English fixes (more RAM, fewer plugins, Aikar's flags…). Owners also get a notification when RAM stays above, or TPS stays below, the thresholds in **Admin → Operations → Growth & alerts**.

> Servers that existed before this update are only watched after they've been started once from the panel.

The beginner-friendly tools are **World Manager** (size, .zip download/upload, safe reset), **MOTD Studio** (colors, gradients and a live server-list preview), **Player Manager** (online / whitelist / OPs / banned, with kick, ban and OP buttons, which also work while offline), **Server Icon**, **Plugins** (one-click installs from Modrinth), and **Enable Bedrock / PE**. That last one installs GeyserMC + Floodgate; on Docker nodes the server's own Bedrock UDP port from the pool (e.g. `19160`) is opened automatically.

More tools:

- **Files → SFTP connection details:** host, port and username (the server id). The customer creates or resets their own SFTP password there; it only works for that one server's folder. Logins are rate-limited per IP and shown in the Activity log. **Import from URL** downloads a public `https://` `.jar` or `.zip` straight into `/plugins`, `/mods` or the world (private / LAN addresses are blocked).
- **Preset Store:** one-click Mace / Crystal PvP, Lifesteal SMP, Paper Survival and Fabric Optimization setups. The right Java version is picked automatically, and a backup is taken first.
- **Plugins → Updates:** checks installed jars against Modrinth (and Paper builds against PaperMC) and updates them, again after an automatic backup.
- **Lag Profiler:** a 0–100 health score from live TPS, RAM, CPU and settings, with "Fix it" links. When the spark plugin is installed it can also run a 30-second spark profile.
- **Schedules:** a visual builder (every day / chosen days / every few hours, in Doha time) for restarts, backups, saves and commands, with 15 / 10 / 5 / 1-minute chat warnings and an optional 10-second countdown.
- **Activity:** who did what (owner, sub-users, staff, SFTP logins).
- **Billing & Domain → Upgrade or downgrade:** change RAM / vCPU mid-month. Only the difference for the days left is charged (or refunded to the wallet), within the node's free RAM and your caps. Owners can also list the server on the public **/servers** directory here.
- Staff and admins can **Save as template** (server board or Billing tab) to turn a server into a hidden store preset.

## 11. Wallet top-ups

Wallet funding is fully automated through online gateways. A customer clicks **Add Funds**, picks an amount (min 10 QAR; also checked against your max-order and wallet caps) and pays on the provider's hosted page. The signed webhook credits the exact amount stored when the payment was created, once, with a ledger entry and audit record. If no gateway has keys, customers see "Online payment gateway awaiting API keys"; if only one is configured, only that one is shown. Manual adjustments (corrections) are made from **Admin -> Users & wallets -> user -> Add Credit / Deduct Credit** (a note is required).

**Stripe (Apple Pay / Google Pay / cards).** Set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`:

1. Stripe Dashboard -> **Developers -> API keys**: copy the secret key into `STRIPE_SECRET_KEY`.
2. **Developers -> Webhooks -> Add endpoint** `https://servers.driftpvp.fun/api/webhooks/stripe` with the events `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed` and `checkout.session.expired`. Copy its signing secret into `STRIPE_WEBHOOK_SECRET`.
3. Enable Apple Pay / Google Pay under **Settings -> Payment methods**, and check that QAR is supported for your Stripe account. Checkout Sessions are created in QAR with automatic payment methods.

**SkipCash (NAPS debit cards, Visa, Mastercard - Qatar).** Set `SKIPCASH_CLIENT_ID`, `SKIPCASH_KEY_ID`, `SKIPCASH_KEY_SECRET` (signs payment requests) and `SKIPCASH_WEBHOOK_SECRET`. In the SkipCash dashboard set the webhook URL to `https://servers.driftpvp.fun/api/webhooks/skipcash` and paste its webhook key into `SKIPCASH_WEBHOOK_SECRET`. `SKIPCASH_SANDBOX=1` targets SkipCash's sandbox; `SKIPCASH_API_URL` overrides the API base (default `https://api.skipcash.app`).

Card details never touch your server. Each payment is credited exactly once (re-deliveries are ignored, and amount/currency mismatches are rejected).

Every wallet transaction has a printable receipt (**Wallet → Receipt**, or `/dashboard/receipts/<id>`).

Renewals are charged from the wallet automatically every 30 days. If the balance is too low, the server enters the unpaid grace period described in section 8 (paused, then deleted when the countdown ends unless it's renewed).

## 12. Updates and backups

Push to `main` → GitHub Actions publishes a new `:latest` image (follow it in the repository's **Actions** tab; the arm64 half is emulated, so it takes a while). Then, on ZimaOS:

```bash
cd /DATA/AppData/mc-hosting/app
docker compose pull && docker compose up -d      # migrations run automatically
```

To roll back, set `WEB_IMAGE=ghcr.io/jalqahtani123/mc-hosting-web:sha-<short>` and run `up -d` again.

Back up the database:

```bash
docker exec mc-host-db pg_dump -U mchost mchost | gzip > /DATA/AppData/mc-hosting/db-$(date +%F).sql.gz
```

Server files, backup archives and uploads (receipts, SFTP host key) are plain folders under `/DATA/AppData/mc-hosting/`, so include them in your ZimaOS backup job.

**Off-site copies (S3 / Cloudflare R2).** Set the `S3_*` variables and every finished backup and World Backup Hold archive is uploaded within about 5 minutes (`<S3_PREFIX>backups/<server>/…` and `<S3_PREFIX>archives/…`). Deleting a backup in the panel deletes its off-site copy too. For R2: create a bucket and an **R2 API token** with Object Read & Write, then use `S3_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com` and `S3_REGION=auto`.

**ZimaOS Host Disk Guard.** When free space on the data disk drops below the floor in **Admin → Operations → Growth & alerts** (default 15 GB), new orders pause automatically. The storefront shows the waitlist, and **Admin → Command center** shows a red banner with the free space. Orders resume on their own once space is freed.

## 13. Growth, community and security features

- **Status page:** `/status` shows live node status, open hosting spots, 30-day uptime bars (Doha days) and a ping-to-Doha tester. Link it from Discord.
- **Install as an app (PWA):** on phones, *Add to Home Screen* gives a full-screen app with an offline page.
- **English | عربي:** the storefront has a language switch that turns the whole store right-to-left. Arabic copy for your homepage sections is edited in **Admin → Appearance → Layout → عربي**; sections without your own Arabic text use built-in translations.
- **Promo bar:** **Admin → Operations → Growth & alerts** shows a bar above the storefront (English + Arabic text) tied to a promo code. It shows how many uses are left and hides itself when the code is used up, expired or disabled.
- **Referrals:** every customer gets a `?ref=CODE` link on their Wallet page. When a referred friend places their first paid order, the referrer gets the reward and the friend a bonus (amounts are set in Growth & alerts; default 10 / 5 QAR). Each friend counts once.
- **Discord:** with `DISCORD_CLIENT_ID/SECRET` customers can sign in with Discord, or link it from **Account**. With the bot variables set, linked customers get your **Client** role while they own an active server, and lose it when they don't (checked every 10 minutes and on every order or deletion). Invite the bot with the **Manage Roles** permission and drag its role above the Client role.
- **Public server directory:** `/servers` lists servers whose owners opted in (Billing & Domain tab), with live player counts and a copy-address button.
- **Node maintenance broadcast:** **Admin → Operations → Nodes → Broadcast** sends `/say [Maintenance] …` to every running server on a node, and can put the node into maintenance mode (new orders skip it; `/status` shows it).
- **Two-factor authentication:** customers and staff can turn on an authenticator app in **Account → Security** and get 8 one-time backup codes. After 5 wrong codes the account waits 10 minutes. **Account** also lists every signed-in device with **Sign out** / **Sign out all others**. Admins can remove a user's 2FA and sign them out everywhere from **Users & wallets → Role & access**.

## 14. Troubleshooting

| Symptom | Fix |
| --- | --- |
| Login loops or "UntrustedHost" | Make sure `AUTH_TRUST_HOST=true`. |
| Redirected to `localhost` or another host | Update to this version, then clear `AUTH_URL` or set it to your public URL (never `localhost`). If you use a different reverse proxy, make sure it forwards `Host` (or `X-Forwarded-Host`) and `X-Forwarded-Proto`. |
| OAuth "redirect_uri_mismatch" | The callback must be exactly `<AUTH_URL>/api/auth/callback/<provider>`. |
| "Docker Engine unreachable" | Mount `/var/run/docker.sock`, then check **Admin → Operations** (it shows whether Docker is reachable). |
| Server stuck in *Crashed* | Open the console tab: itzg prints the reason (EULA, download, memory). Fix it, then press **Start**. |
| Storefront says *Out of Stock* | Raise the slots / RAM in **Admin → Command center** or on the node, or set a node back to *Online*. |
| Crafty monitor shows "Cannot reach Crafty Controller" | Check `CRAFTY_URL` (include `https://` and `:8443`), the API key, and `CRAFTY_INSECURE_TLS=true` for a self-signed LAN certificate. |
| Bedrock players can't join | Restart the server after enabling Bedrock, and forward the same port number as **UDP** on your router. |
| Players can't connect | Check router port forwarding for the server's port and that `PUBLIC_IP` / the node's public IP is right. |
| DNS badge is red / "DNS not automated" | Check the token has **DNS → Edit** on the zone and that `CLOUDFLARE_ZONE_ID` is that zone's ID, then press **Re-sync DNS**. The hover text shows Cloudflare's error. |
| SFTP: "connection refused" | Map and forward `2022/tcp`, and check that `SFTP_ENABLED` isn't `false`. The username is the server id shown in Files → SFTP. |
| Stripe / SkipCash payment made but wallet not credited | Check the webhook endpoint URL (`/api/webhooks/stripe`, `/api/webhooks/skipcash`) and its secret (Stripe → Webhooks → recent deliveries should show `200`). Re-sending the event is safe. |
| Orders paused with free spots | The Host Disk Guard tripped. Free disk space or lower the floor in Operations → Growth & alerts. |
| Customer lost their 2FA phone | They can use a backup code; otherwise an admin can reset 2FA from Users & wallets → Role & access. |
| Discord role not given | The user must have linked Discord, own an ACTIVE server and be in your guild, and the bot's role must be above the Client role. |

Logs: `docker logs -f mc-host-web` · Health check: `curl http://localhost:3084/api/health`

## Emergency fallback (port 3085)

`mc-host-fallback` is a tiny separate container that lists every `driftpvp_customer_*` server straight from Docker and lets you start, stop or restart it. It does not use the website or the database, so it still works when `mc-host-web` is down.

- Open `http://<zimaos-ip>:3085`. Sign in with `ADMIN_EMAIL` and `FALLBACK_ADMIN_PASSWORD` (or `CRON_SECRET` if you did not set one). It refuses to run with no password.
- Keep the port on your LAN or behind tunnel access rules. Anyone who signs in can stop every customer server.
- Customer servers are standalone containers with restart policy `unless-stopped`. Restarting, updating or crashing `mc-host-web` does not stop them.
- After the website was offline for more than `DOWNTIME_OUTAGE_MINUTES` (default 5), no server is suspended, deleted or stopped by a schedule for `DOWNTIME_GRACE_HOURS` (default 6) after it comes back.
- If you stop a server here, the website may start it again when it is back, because it still sees the server as wanted running. Press Stop in the panel to make it stick.

## Custom builder limits & tiers

Customers can build their own server (the RAM slider on `/configure` and `/order`), or pick a tier when packages are on. The
prices and caps below come from the database formula (Admin, Plan Formula at `/admin/plans`). Checkout re-checks every value
on the server and never trusts a price from the browser.

### Tiers

| Tier | RAM | vCPU | NVMe disk | Player slots | Backup slots | Databases | Price / month |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Beginner (`demo-beginner`) | 2 GB | 2 | 10 GB | 20 | 1 | 0 | 10 QAR |
| Starter (`demo-starter`) | 2 GB | 1 | 10 GB | 10 | 1 | 0 | 25 QAR |
| Pro (`demo-pro`) | 4 GB | 2 | 25 GB | 40 | 3 | 1 | 60 QAR |
| Elite (`demo-elite`) | 8 GB | 4 | 60 GB | 100 | 5 | 2 | 120 QAR |

The Beginner tier is added by Demo Mode when the plan table is empty. On an install that already has plans, add it in the
Package Studio with the same values. Its 10 GB disk is smaller than the formula's 20 GB for 2 GB of RAM, because it is a fixed
package.

### Formula fields and shipped defaults

Every extra has a whole-QAR price per unit per month (0 = included) and a public cap (0 = not offered). The shipped defaults
offer nothing extra, so a custom build costs only its RAM.

| Field | Default | Meaning |
| --- | --- | --- |
| Price per GB | 5 QAR | RAM is the billed base |
| Min / max RAM, RAM step | 2 / 16 GB, 1 GB | Slider range and step, anchored at the minimum |
| vCPU tiers | 2, 3, 4, 6 | Cores follow RAM, plus any extra vCPU |
| NVMe per GB of RAM | 10 GB | Disk follows RAM, plus any extra NVMe |
| Max players per GB | 10 | Player slots follow RAM, plus any extra slots |
| Backups included | 3 | Backup slots follow the formula, plus any extra slots |
| Databases included | 1 | Every custom build gets this many |
| Extra vCPU price / max | 0 / 0 | Per extra core, up to the cap |
| Extra NVMe price / max | 0 / 0 | Per extra GB, up to the cap |
| Extra port price / max | 0 / 0 | Keep the max at 0 (see the note below) |
| Extra backup price / max | 0 / 0 | Per extra slot, up to the cap |
| Extra database price / max | 0 / 0 | Per extra database, up to the cap |
| Extra player price / max | 0 / 0 | Per extra slot, up to the cap |
| Admin max RAM | 0 | Admin RAM ceiling (0 = same as Max RAM) |
| Admin cap multiplier | 1 | Multiplies every public extra cap for admins |
| Admin quotes may exceed free node RAM | off | See the admin override note below |

### Example custom build

This is the fixed example in the test suite (`tests/builder-limits-extended.test.ts`). It uses the example price list below,
which is not the shipped default.

Example request: 6 GB RAM, 2 extra vCPU, 40 extra GB NVMe, 2 extra backup slots, 1 extra database, 20 extra player slots.

| Resource | Exact spec | Cap for this plan | Line cost |
| --- | --- | --- | --- |
| RAM | 6 GB | up to 16 GB | 6 × 5 QAR = 30.00 QAR |
| vCPU | 5 cores (3 from RAM + 2 extra) | extra up to 4 cores | 2 × 5 QAR = 10.00 QAR |
| NVMe disk | 100 GB (60 from RAM + 40 extra) | extra up to 100 GB | 40 × 1 QAR = 40.00 QAR |
| Player slots | 80 (60 from RAM + 20 extra) | extra up to 40 | 20 × 1 QAR = 20.00 QAR |
| Backup slots | 5 (3 included + 2 extra) | extra up to 4 | 2 × 2 QAR = 4.00 QAR |
| Databases | 2 (1 included + 1 extra) | extra up to 2 | 1 × 10 QAR = 10.00 QAR |
| Dedicated port | 1 (included) | no extra ports | included |
| **Total** | | | **114.00 QAR / month** |

The example price list is: vCPU 5 QAR, NVMe 1 QAR per GB, backup slot 2 QAR, database 10 QAR, player slot 1 QAR, with the
caps shown above. On the shipped defaults the same request costs 30.00 QAR (RAM only), because no extra is offered.

### How an admin changes the limits

1. Open **Admin → Plans** (Package & Pricing Studio) and scroll to **Custom RAM slider formula & limits**.
2. Change the RAM, tier and per-GB fields, or the **Extra resources & caps** card: prices are whole QAR per unit (0 = included),
   and the **Max** fields are the public caps (0 = not offered).
3. Use **Admin limits** to set the admin RAM ceiling and the cap multiplier, and to decide whether admin quotes may exceed the
   node's free RAM. The preview on the right shows the storefront card as customers will see it.
4. Press **Save**. Validation refuses a port cap above 0, an admin RAM ceiling below the public maximum, a multiplier outside
   1 to 10, and negative or fractional prices. The change is audited as `plan_config.update`.

### Rules that apply on the server

- Every quantity must be a whole, non-negative number. Negative, decimal, NaN, Infinity and text values are rejected with a
  clear message. Values above a cap or below a minimum are clamped to the nearest allowed value, and the server never charges for the clamped-away amount.
- The RAM a customer can pick never exceeds the node pool's free RAM, except for admins with the override flag. The flag lets
  admin quotes go above the pool figure, but checkout still needs a node with room, so it cannot overbook a host.
- Admins get the admin caps (the public caps × the multiplier, and the admin RAM ceiling). Customers never do.
- Extra ports are not sold yet. Each server still gets one dedicated port, so the checkout refuses any extra port request.
  Keep **Max extra ports** at 0 until the provisioner can map more than one port per server.
