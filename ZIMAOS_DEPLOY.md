# Deploying on ZimaOS

This guide takes you from a fresh ZimaOS box to a public panel at `https://panel.yourdomain` with real Minecraft servers running on the same machine.

| What | Where |
| --- | --- |
| Web panel | `http://<zimaos-ip>:3080` (container port 3000) |
| Database | `postgres:16-alpine`, data in `/DATA/AppData/mc-hosting/postgres` |
| Minecraft server files | `/DATA/AppData/mc-hosting/servers/<server-id>` |
| Backups | `/DATA/AppData/mc-hosting/backups/<server-id>` |
| Minecraft ports | `25565–25665/tcp` (Java) · `19132/udp` (Bedrock), configurable per node |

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
3. seeds the default node, QAR plans, the 3 QAR custom-subdomain add-on, presets, site settings, sample servers and the first **ADMIN** user. The seed is skipped automatically when the database already has users.

## 3. Environment variables

Set these before the first start. Everything else in `.env.example` is optional.

| Variable | Value |
| --- | --- |
| `AUTH_SECRET` | Random string: `openssl rand -base64 32` |
| `POSTGRES_PASSWORD` | A strong database password |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Your first admin login. **Change the default.** |
| `AUTH_URL` | The public URL, e.g. `https://panel.driftpvp.fun` (or `http://<zimaos-ip>:3080` without a tunnel) |
| `AUTH_TRUST_HOST` | `true` (already set in the compose file; required behind Cloudflare Tunnel) |
| `PUBLIC_IP` | The public IPv4 players connect to (your router's WAN IP) |
| `DOMAIN_SUFFIX` | Domain for customer subdomains, e.g. `driftpvp.fun` |
| `PROVISIONER_MODE` | `mock` to try it out, `docker` for real servers (see step 6) |

> `SEED_DEMO=true` gives the sample `player@example.com` / `staff@example.com` accounts known passwords. Keep it `false` on a public install.

## 4. First login

1. Open `http://<zimaos-ip>:3080/login` and sign in with `ADMIN_EMAIL` / `ADMIN_PASSWORD`.
2. **Dashboard → Account**: change your password.
3. **Admin → Command center**: set **Max server slots** and **Max allocatable RAM** to what this box can really host.
4. **Admin → Operations → Nodes**: edit *ZimaOS Local* and set the public IP, port range and backend (`Docker`).
5. **Admin → Appearance**: set the brand name, colors, currency (QAR by default), Discord invite and your **top-up payment instructions**, then click **Publish**.

## 5. Cloudflare Tunnel (HTTPS for the panel)

1. Cloudflare dashboard → **Zero Trust** → **Networks** → **Tunnels** → **Create a tunnel** (Cloudflared). Name it e.g. `zimaos`.
2. Run the connector on ZimaOS. Either install **Cloudflared** from the ZimaOS App Store and paste the token, or:

   ```bash
   docker run -d --name cloudflared --restart unless-stopped --network host \
     cloudflare/cloudflared:latest tunnel --no-autoupdate run --token <YOUR_TOKEN>
   ```

3. In the tunnel → **Public Hostname** → **Add**:
   - Subdomain: `panel`, Domain: `driftpvp.fun`
   - Service: **HTTP** → `localhost:3080`
4. Set `AUTH_URL=https://panel.driftpvp.fun` and restart the app.

> **`localhost` gotcha:** `localhost:3080` only works when cloudflared uses **host networking** (as in the command above). If your cloudflared container runs on a bridge network, use `http://<zimaos-lan-ip>:3080` as the service instead.

Cloudflare Tunnel only carries the **web panel**. Minecraft game traffic is raw TCP/UDP, so players connect straight to your public IP:

- Forward `25565–25665/tcp` (and `19132/udp` for Bedrock) on your router to the ZimaOS LAN IP.
- Create a **DNS-only (grey cloud)** `A` record, e.g. `mc.driftpvp.fun → <PUBLIC_IP>`.
- For each custom subdomain a customer buys, add an SRV record so players don't need the port. The Discord order notification shows the subdomain and port:
  `_minecraft._tcp.myserver.driftpvp.fun  SRV  0 5 <port> mc.driftpvp.fun`

## 6. Server provisioner modes

| Mode | What happens on purchase |
| --- | --- |
| `mock` | Simulated boot, console, telemetry and players. Files and backups are still real directories. Use it to try the panel safely. |
| `docker` | Creates an `itzg/minecraft-server` container (or `itzg/minecraft-bedrock-server` / `itzg/mc-proxy` for Bedrock/Velocity) with the exact `MEMORY`, `TYPE`, `VERSION`, CPU limit and an automatically allocated host port. Server files are bind-mounted from `/DATA/AppData/mc-hosting/servers/<id>`. |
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
2. Authorized redirect URI: `https://panel.driftpvp.fun/api/auth/callback/google`
3. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

**Apple** (requires a paid Apple Developer account and HTTPS)

1. Create an **App ID** with *Sign in with Apple*, then a **Services ID** (e.g. `fun.driftpvp.web`). Under *Configure*, add the domain `panel.driftpvp.fun` and the return URL `https://panel.driftpvp.fun/api/auth/callback/apple`.
2. Create a **Key** with *Sign in with Apple* and download `AuthKey_XXXX.p8`.
3. Generate the secret (valid for 180 days, so set a reminder to renew it):

   ```bash
   node scripts/apple-secret.mjs --team <TEAM_ID> --key <KEY_ID> --client fun.driftpvp.web --p8 ./AuthKey_XXXX.p8
   ```

4. Set `APPLE_ID` (the Services ID) and `APPLE_SECRET` (the printed JWT).

**Password resets** are emailed when `SMTP_*` is configured. Without SMTP, the link is printed in the container log, and admins can generate and copy a reset link (or set a password) from **Admin → Users & wallets**.

## 8. Hosting spots, unpaid servers and the waitlist

**Strict hosting spots.** In **Admin → Command center → Hosting spots & billing rules**, set **Max active customer spots** (0–100). If you only have room for one customer, set it to `1`. When every spot is taken:

- the storefront shows **"0 Hosting Spots Available — Currently Full (1/1 Occupied)"**,
- every Order / Deploy button is disabled, and checkout re-checks this inside a locked database transaction, so two buyers can't grab the last spot at the same time,
- visitors can join the **waitlist**. When a spot frees up (a server is deleted or terminated, or you raise the limit), everyone waiting gets an email and your Discord gets a ping. You can also press **Notify now** in the waitlist card.

Staff-only servers (internal or test worlds) never use a customer spot. Toggle the eye icon in **Admin → Servers**, or use **Mark Staff Only** in the Crafty monitor.

**Spend limits.** You can also cap the **max order amount** and the **max wallet balance**, either globally (Command center) or per customer (**Users & wallets → user → Spend limits**). Top-up tickets, top-up approvals and manual credits that would exceed the cap are refused with a clear message.

**Unpaid servers: 5-day grace period.** When a server's paid month ends and the wallet can't renew it:

1. **Day 0:** the server is paused (`GRACE_PERIOD`). The customer gets a red dashboard banner, an in-app notice and an email: *"Payment overdue: You have 5 days remaining to renew or download your files before your server is permanently deleted."* Your Discord **Billing alerts** webhook is pinged. Server cards and the admin server board show a live countdown.
2. **During the grace period:** the customer can still download the world (.zip), use **Files** and **Backups**, renew from their wallet (which reactivates the server immediately), or press **Message Owners to Hold My World Backup**. That opens an **URGENT** World Backup Hold ticket in the support desk, where staff can press **Archive world now**.
3. **24 hours before the end:** a last-day reminder is sent.
4. **When the countdown ends:** the server is deleted and its spot is released to the waitlist. If a hold ticket is open, the files are archived first to `/DATA/AppData/mc-hosting/backups/archives/` (staff can download archives from the ticket). Otherwise the backups are deleted too, to free disk space.

The grace length is configurable (1–30 days). Admins can end a grace period early, for example after a cash payment, with **Unsuspend** in **Admin → Servers**. The lifecycle runs every 30 seconds inside the panel. You can also trigger it from outside:

```bash
curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://panel.driftpvp.fun/api/cron/lifecycle
```

## 9. Crafty Controller monitor (Admin & Staff)

**Admin → Crafty monitor** shows every server on your Crafty Controller 4 install: running, stopped or crashed, live CPU and RAM, players, and Start / Stop / Restart / Kill controls. Customers never see this page; the route, the API and the actions all check for the STAFF or ADMIN role.

1. In Crafty: **Panel Config → API Keys → create a key** with access to your servers.
2. Set `CRAFTY_URL=https://<crafty-host>:8443` and `CRAFTY_API_TOKEN=<key>`. Crafty uses a self-signed certificate by default, so only on your own LAN also set `CRAFTY_INSECURE_TLS=true`.
3. Without these variables the page shows a simulated fleet, so you can try it out first.

**Migrating customers:** press **Link to customer** on a Crafty server to attach it to a customer's account with a monthly price. They then see it in their dashboard with power controls and the live console, and it's billed from their wallet like any other server. Internal servers can be marked **Staff Only** so they stay hidden from the storefront and never use a hosting spot. **Unlink** removes the panel record only; the server keeps running in Crafty.

## 10. Server panel tools (for your customers)

The server page is a 3-column game panel:

- **Header:** server icon, a click-to-copy address, an uptime counter, a live status badge, power buttons and the **Java runtime** picker (Automatic, 25, 21, 17 or 8).
- **Left:** a server quick-switcher, `Ctrl+K` tool search, and every tool.
- **Center:** the live console (Terminal / Lite views, search, Warnings / Errors filters, quick-command pills) above live CPU, memory, disk, TPS and network graphs.
- **Right:** players online, server info and shortcuts.

The beginner-friendly tools are **World Manager** (size, .zip download/upload, safe reset), **MOTD Studio** (colors, gradients and a live server-list preview), **Player Manager** (online / whitelist / OPs / banned, with kick, ban and OP buttons, which also work while offline), **Server Icon**, **Plugins** (one-click installs from Modrinth), and **Enable Bedrock / PE**. That last one installs GeyserMC + Floodgate; on Docker nodes the Bedrock UDP port is opened automatically, using the same port number as the Java server.

## 11. Wallet top-ups (no card payments)

1. A customer clicks **Add Funds / Top Up**, sees your instructions and opens a **Top-Up Request Ticket**.
2. You receive it in **Admin → Support desk** (and on Discord, if a webhook is set).
3. After confirming payment, click **Approve & credit wallet**. The ledger entry and an audit log record are created, and the customer is notified in the ticket.
4. Manual adjustments (cash, corrections) are made from **Admin → Users & wallets → user → + Add Credit / − Deduct Credit**, and a note is required.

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

Server files and backup archives are plain folders under `/DATA/AppData/mc-hosting/`, so include them in your ZimaOS backup job.

## 13. Troubleshooting

| Symptom | Fix |
| --- | --- |
| Login loops or "UntrustedHost" | Make sure `AUTH_TRUST_HOST=true` and that `AUTH_URL` matches the URL in the browser. |
| OAuth "redirect_uri_mismatch" | The callback must be exactly `<AUTH_URL>/api/auth/callback/<provider>`. |
| "Docker Engine unreachable" | Mount `/var/run/docker.sock`, then check **Admin → Operations** (it shows whether Docker is reachable). |
| Server stuck in *Crashed* | Open the console tab: itzg prints the reason (EULA, download, memory). Fix it, then press **Start**. |
| Storefront says *Out of Stock* | Raise the slots / RAM in **Admin → Command center** or on the node, or set a node back to *Online*. |
| Crafty monitor shows "Cannot reach Crafty Controller" | Check `CRAFTY_URL` (include `https://` and `:8443`), the API key, and `CRAFTY_INSECURE_TLS=true` for a self-signed LAN certificate. |
| Bedrock players can't join | Restart the server after enabling Bedrock, and forward the same port number as **UDP** on your router. |
| Players can't connect | Check router port forwarding for the server's port and that `PUBLIC_IP` / the node's public IP is right. |

Logs: `docker logs -f mc-host-web` · Health check: `curl http://localhost:3080/api/health`
