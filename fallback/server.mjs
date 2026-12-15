// mc-host-fallback: emergency control for customer Minecraft containers when the main website is down.
// Zero dependencies. No Next.js, no PostgreSQL. Talks only to the Docker socket.
import http from "node:http";
import { checkBasicAuth, NAME_RE, ACTIONS, toRow } from "./lib.mjs";
import { PAGE } from "./page.mjs";

const SOCKET = process.env.DOCKER_SOCKET || "/var/run/docker.sock";
const PORT = Number(process.env.PORT) || 3085;
const EMAIL = (process.env.ADMIN_EMAIL || "").trim();
// The .env.example placeholder is a publicly known string: it must never work as a password.
const PLACEHOLDER_PASSWORDS = new Set(["your-fallback-password", "your-strong-admin-password"]);
const rawPassword = process.env.FALLBACK_ADMIN_PASSWORD || process.env.CRON_SECRET || "";
const PASSWORD = PLACEHOLDER_PASSWORDS.has(rawPassword) ? "" : rawPassword;

function docker(method, path, timeout = 8000) {
  return new Promise((resolve, reject) => {
    const req = http.request({ socketPath: SOCKET, method, path: `/v1.43${path}`, timeout }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString() }));
    });
    req.on("timeout", () => req.destroy(new Error("Docker timeout")));
    req.on("error", reject);
    req.end();
  });
}

const json = (res, status, body) => {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
};

const failures = new Map(); // ip -> { n, until }
function blocked(ip) {
  const f = failures.get(ip);
  return !!f && f.until > Date.now();
}
function recordFailure(ip) {
  const f = failures.get(ip) ?? { n: 0, until: 0 };
  f.n += 1;
  if (f.n >= 5) {
    f.until = Date.now() + 60_000;
    f.n = 0;
  }
  failures.set(ip, f);
}

async function listContainers() {
  const filters = encodeURIComponent(JSON.stringify({ name: ["driftpvp_customer_"] }));
  const r = await docker("GET", `/containers/json?all=true&filters=${filters}`);
  if (r.status !== 200) throw new Error(`Docker said ${r.status}`);
  const entries = JSON.parse(r.body).filter((c) => NAME_RE.test((c.Names?.[0] ?? "").replace(/^\//, "")));
  const rows = await Promise.all(
    entries.map(async (c) => {
      const running = c.State === "running" || c.State === "restarting";
      const [inspect, stats] = await Promise.all([
        docker("GET", `/containers/${c.Id}/json`).then((x) => (x.status === 200 ? JSON.parse(x.body) : null)).catch(() => null),
        running ? docker("GET", `/containers/${c.Id}/stats?stream=false&one-shot=true`, 5000).then((x) => (x.status === 200 ? JSON.parse(x.body) : null)).catch(() => null) : null,
      ]);
      return toRow(c, inspect, stats);
    }),
  );
  return rows.sort((a, b) => Number(b.running) - Number(a.running) || a.name.localeCompare(b.name));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", "http://x");
  const ip = String(req.headers["cf-connecting-ip"] || req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();
  try {
    if (url.pathname === "/healthz") return json(res, 200, { ok: true });
    if (!EMAIL || !PASSWORD) return json(res, 503, { error: "Fallback is not configured. Set ADMIN_EMAIL and FALLBACK_ADMIN_PASSWORD (or CRON_SECRET)." });
    if (blocked(ip)) return json(res, 429, { error: "Too many wrong passwords. Try again in a minute." });
    if (!checkBasicAuth(req.headers.authorization, EMAIL, PASSWORD)) {
      recordFailure(ip);
      res.writeHead(401, { "WWW-Authenticate": 'Basic realm="DriftPVP fallback", charset="UTF-8"', "Content-Type": "text/plain" });
      return res.end("Sign in with your admin email and the fallback password.");
    }
    if (req.method === "GET" && url.pathname === "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Frame-Options": "DENY", "Content-Security-Policy": "default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'" });
      return res.end(PAGE);
    }
    if (req.method === "GET" && url.pathname === "/api/containers") return json(res, 200, { servers: await listContainers() });
    const m = url.pathname.match(/^\/api\/containers\/([^/]+)\/(start|stop|restart)$/);
    if (req.method === "POST" && m) {
      // a custom header cannot be sent by a cross-site form, so this blocks CSRF on top of basic auth
      if (req.headers["x-requested-with"] !== "fallback") return json(res, 400, { error: "Missing header" });
      const name = decodeURIComponent(m[1]);
      if (!NAME_RE.test(name)) return json(res, 400, { error: "Only driftpvp_customer_* containers can be controlled here." });
      const r = await docker("POST", `/containers/${encodeURIComponent(name)}/${ACTIONS[m[2]]}`, 60_000);
      if (r.status >= 400 && r.status !== 304) return json(res, 502, { error: `Docker said ${r.status}: ${r.body.slice(0, 200)}` });
      console.log(`[fallback] ${m[2]} ${name} by ${EMAIL} from ${ip}`);
      return json(res, 200, { ok: true });
    }
    json(res, 404, { error: "Not found" });
  } catch (err) {
    json(res, 500, { error: err instanceof Error ? err.message : "Failed" });
  }
});

server.listen(PORT, () => console.log(`[fallback] listening on :${PORT}${EMAIL && PASSWORD ? "" : " (NOT CONFIGURED: set ADMIN_EMAIL and FALLBACK_ADMIN_PASSWORD)"}`));
