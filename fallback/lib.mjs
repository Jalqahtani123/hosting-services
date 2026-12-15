// Pure helpers for the fallback service. No dependencies.
import crypto from "node:crypto";

export const NAME_RE = /^driftpvp_customer_[a-z0-9][a-z0-9_.-]{0,60}$/i;
export const ACTIONS = { start: "start", stop: "stop?t=45", restart: "restart?t=45" };

const digest = (v) => crypto.createHash("sha256").update(String(v)).digest();

/** Constant-time check of an Authorization: Basic header against ADMIN_EMAIL + password. */
export function checkBasicAuth(header, email, password) {
  if (!email || !password || typeof header !== "string" || !header.startsWith("Basic ")) return false;
  let decoded = "";
  try {
    decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
  } catch {
    return false;
  }
  const i = decoded.indexOf(":");
  if (i < 0) return false;
  const userOk = crypto.timingSafeEqual(digest(decoded.slice(0, i).trim().toLowerCase()), digest(String(email).trim().toLowerCase()));
  const passOk = crypto.timingSafeEqual(digest(decoded.slice(i + 1)), digest(password));
  return userOk && passOk;
}

export function formatBytes(n) {
  if (!Number.isFinite(n) || n < 0) return "-";
  if (n < 1024 ** 2) return `${Math.round(n / 1024)} KB`;
  if (n < 1024 ** 3) return `${Math.round(n / 1024 ** 2)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}

/** Memory in use from a Docker stats sample (page cache excluded, like `docker stats`). */
export function memoryUsed(stats) {
  const m = stats?.memory_stats;
  if (!m || typeof m.usage !== "number") return null;
  const cache = m.stats?.inactive_file ?? m.stats?.total_inactive_file ?? m.stats?.cache ?? 0;
  return Math.max(0, m.usage - cache);
}

export function uptime(startedAt, now = Date.now()) {
  const t = Date.parse(startedAt);
  if (!Number.isFinite(t) || t <= 0 || startedAt.startsWith("0001")) return "-";
  const s = Math.max(0, Math.floor((now - t) / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
}

/** Shapes one row from Docker's list entry, its inspect output and an optional stats sample. */
export function toRow(entry, inspect, stats, now = Date.now()) {
  const name = (entry.Names?.[0] ?? "").replace(/^\//, "");
  const running = entry.State === "running" || entry.State === "restarting";
  const mem = running ? memoryUsed(stats) : null;
  const limit = stats?.memory_stats?.limit;
  return {
    name,
    state: entry.State,
    running,
    uptime: running ? uptime(inspect?.State?.StartedAt ?? "", now) : "-",
    memory: mem === null ? "-" : formatBytes(mem),
    memoryLimit: running && typeof limit === "number" && limit < 2 ** 50 ? formatBytes(limit) : null,
    restartPolicy: inspect?.HostConfig?.RestartPolicy?.Name ?? "",
  };
}
