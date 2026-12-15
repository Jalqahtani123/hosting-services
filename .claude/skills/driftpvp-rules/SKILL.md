---
name: driftpvp-rules
description: Non-negotiable rules for the DriftPVP hosting platform (money, ports, DNS, RBAC, provisioning, redirects, UI). Read before changing auth, wallet, ports, DNS, provisioner, permissions or customer-facing UI.
---

# DriftPVP rules

**Money.** Integer minor units (1 QAR = 100). Every wallet change goes through `adjustWallet`. Checkout and upgrades run in serializable transactions; prices are recomputed server-side. Refunds never exceed what was paid.

**Roles.** At most one ADMIN, ever (`assertAssignableRole`). Staff never mint wallet money, reset an admin's password, delete or archive servers, wipe or reinstall, or edit ports or subdomains. Server-side masking of customer email, wallet and IPs for staff. Page gates redirect (`pageGate` / `requireAdmin`); actions and APIs throw or return 403.

**Ports.** Customers only get 25600-25699 TCP and 19160-19259 UDP. Never 25565, never anything below 25600, never the panel port 3084. Admin overrides outside the pool show a non-blocking amber warning.

**DNS.** Cloudflare A and SRV records, unproxied, TTL 60, upserted on create, edit, delete and archive. Badge wording comes from `src/lib/dns-badge.ts`.

**Customers never see** provisioner backend names, internal URLs, tokens, UUIDs or node hostnames. Use `customer-safe.ts` and `scrubInternalMessage`.

**Redirects.** Never `localhost:3000`; derive origins with `getRequestOrigin` / `linkBase()`. `AUTH_URL` is the public URL, and `AUTH_TRUST_HOST=true`.

**Seeds.** Production seed is clean: one generated-password admin, no demo servers, users, promos or nodes. Test fixtures only in `prisma/seed-test.ts`.

**UI.** No duplicate cards, no stubs or TODOs, no hydration mismatches, no console errors, no overflow at 390x844 or 1440x900. Respect `prefers-reduced-motion`.
