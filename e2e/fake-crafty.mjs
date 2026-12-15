#!/usr/bin/env node
/**
 * Fake Crafty Controller 4 API v2 for automated tests (no dependencies, plain HTTP, in-memory state).
 *
 * Run:
 *   CRAFTY_API_TOKEN=test-token FAKE_CRAFTY_PORT=8443 node e2e/fake-crafty.mjs
 * Then start the panel with:
 *   CRAFTY_URL=http://127.0.0.1:8443 CRAFTY_API_TOKEN=test-token
 *   (optional) CRAFTY_SERVERS_DIR=<value printed on start> to exercise the mounted-folder file path.
 *
 * Env: FAKE_CRAFTY_PORT (default 8443) · CRAFTY_API_TOKEN (required Bearer token; any non-empty token when unset)
 *      FAKE_CRAFTY_DIR (servers dir; default a fresh temp dir) · FAKE_CRAFTY_SEED=1 seeds two owner servers (Velocity 25565, Lobby 25577)
 * Test helpers (no auth): POST /__fake/players/{id} {"players":["A","B"]} · POST /__fake/reset · GET /__fake/state
 * Implements exactly the endpoints src/lib/crafty.ts calls (see ASSUMED notes in src/lib/crafty-payload.ts).
 */
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

const PORT = Number(process.env.FAKE_CRAFTY_PORT || 8443);
const TOKEN = process.env.CRAFTY_API_TOKEN || "";
const ROOT = process.env.FAKE_CRAFTY_DIR || fs.mkdtempSync(path.join(os.tmpdir(), "fake-crafty-"));
fs.mkdirSync(ROOT, { recursive: true });

/** @type {Map<string, any>} */
const servers = new Map();

function addServer({ name, port, execution_command, type = "minecraft-java", version = "1.21.4", running = false }) {
  const id = crypto.randomUUID();
  const dir = path.join(ROOT, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "server.properties"), `#Minecraft server properties\nserver-port=${port}\nmotd=A Minecraft Server\nmax-players=20\n`);
  fs.writeFileSync(path.join(dir, "server.jar"), "fake-jar");
  const s = {
    server_id: id,
    server_name: name,
    server_port: port,
    type,
    version,
    execution_command: execution_command || "java -Xms1G -Xmx1G -jar server.jar nogui",
    running,
    started: running ? new Date().toISOString() : null,
    players: [],
    logs: [`[${stamp()} INFO]: Fake Crafty created server ${name}`],
    backups: [],
    dir,
  };
  servers.set(id, s);
  return s;
}

function reset() {
  servers.clear();
  if (process.env.FAKE_CRAFTY_SEED === "1") {
    addServer({ name: "Velocity", port: 25565, running: true });
    addServer({ name: "Lobby", port: 25577, running: true });
  }
}
reset();

function stamp() {
  return new Date().toISOString().slice(11, 19);
}
const pub = (s) => ({ server_id: s.server_id, server_name: s.server_name, server_port: s.server_port, type: s.type, execution_command: s.execution_command, version: s.version });
const ok = (res, data, status = 200) => send(res, status, { status: "ok", data });
const err = (res, status, msg) => send(res, status, { status: "error", error: "FAKE_CRAFTY_ERROR", error_data: msg });
function send(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(text) });
  res.end(text);
}

function safeJoin(s, rel) {
  const clean = String(rel ?? "").replace(/\\/g, "/");
  if (clean.includes("\0")) throw new Error("bad path");
  const full = path.resolve(s.dir, "." + path.posix.normalize("/" + clean));
  if (full !== s.dir && !full.startsWith(s.dir + path.sep)) throw new Error("Path escapes server directory");
  return full;
}

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks)));
  });
}

function parseMultipart(buf, contentType) {
  const m = /boundary=(.+)$/.exec(contentType || "");
  if (!m) return null;
  const boundary = Buffer.from("--" + m[1]);
  const fields = {};
  let file = null;
  let pos = buf.indexOf(boundary);
  while (pos !== -1) {
    const next = buf.indexOf(boundary, pos + boundary.length);
    if (next === -1) break;
    const part = buf.subarray(pos + boundary.length + 2, next - 2); // strip CRLF
    const sep = part.indexOf("\r\n\r\n");
    if (sep !== -1) {
      const head = part.subarray(0, sep).toString();
      const body = part.subarray(sep + 4);
      const name = /name="([^"]+)"/.exec(head)?.[1];
      const filename = /filename="([^"]*)"/.exec(head)?.[1];
      if (filename !== undefined) file = { name: filename, data: body };
      else if (name) fields[name] = body.toString();
    }
    pos = next;
  }
  return { fields, file };
}

function cpDir(from, to) {
  fs.rmSync(to, { recursive: true, force: true });
  fs.cpSync(from, to, { recursive: true });
}

function setRunning(s, running) {
  s.running = running;
  s.started = running ? new Date().toISOString() : null;
  if (!running) s.players = [];
  s.logs.push(`[${stamp()} INFO]: ${running ? "Server started" : "Server stopped"}`);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://x");
    const p = url.pathname;
    const raw = await readBody(req);

    // Test helpers
    if (p === "/__fake/reset" && req.method === "POST") return reset(), ok(res, "reset");
    if (p === "/__fake/state") return ok(res, { root: ROOT, servers: [...servers.values()].map((s) => ({ ...pub(s), running: s.running, players: s.players })) });
    let m = /^\/__fake\/players\/([^/]+)$/.exec(p);
    if (m && req.method === "POST") {
      const s = servers.get(m[1]);
      if (!s) return err(res, 404, "Server not found");
      s.players = JSON.parse(raw.toString() || "{}").players ?? [];
      return ok(res, s.players);
    }

    if (!p.startsWith("/api/v2/")) return err(res, 404, "Not found");
    const auth = req.headers.authorization || "";
    const bearer = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    if (!bearer || (TOKEN && bearer !== TOKEN)) return err(res, 401, "Token invalid");
    const api = p.slice("/api/v2".length);
    const jsonBody = () => (raw.length ? JSON.parse(raw.toString()) : {});

    if (api === "/servers" && req.method === "GET") return ok(res, [...servers.values()].map(pub));
    if (api === "/servers" && req.method === "POST") {
      const b = jsonBody();
      const d = b?.minecraft_java_create_data?.download_jar_create_data;
      if (!b?.name || b.create_type !== "minecraft_java" || !d || !d.type || !d.version || !d.mem_max || !d.server_properties_port || d.agree_to_eula !== true) return err(res, 400, "Invalid create payload");
      if ([...servers.values()].some((s) => s.server_port === d.server_properties_port)) return err(res, 400, "Port already in use");
      const s = addServer({ name: b.name, port: d.server_properties_port, execution_command: `java -Xms${d.mem_min}G -Xmx${d.mem_max}G -jar server.jar nogui`, version: d.version });
      return ok(res, { new_server_id: s.server_id }, 201);
    }

    m = /^\/servers\/([^/]+)(\/.*)?$/.exec(api);
    if (!m) return err(res, 404, "Not found");
    const s = servers.get(decodeURIComponent(m[1]));
    if (!s) return err(res, 404, "Server not found");
    const sub = m[2] || "";

    if (sub === "" && req.method === "GET") return ok(res, pub(s));
    if (sub === "" && req.method === "PATCH") {
      const b = jsonBody();
      if (b.server_port !== undefined) s.server_port = Number(b.server_port);
      if (b.execution_command !== undefined) s.execution_command = String(b.execution_command);
      return ok(res, pub(s));
    }
    if (sub === "" && req.method === "DELETE") {
      fs.rmSync(s.dir, { recursive: true, force: true });
      servers.delete(s.server_id);
      return ok(res, { server_id: s.server_id });
    }
    if (sub === "/stats" && req.method === "GET") {
      const mem = s.running ? 600 + s.players.length * 50 : 0;
      const max = Number(/-Xmx(\d+)G/.exec(s.execution_command)?.[1] || 1) * 1024;
      return ok(res, {
        running: s.running,
        crashed: false,
        cpu: s.running ? 7.5 + s.players.length : 0,
        mem: s.running ? `${mem}MB` : "0",
        mem_percent: s.running ? Math.round((mem / max) * 1000) / 10 : 0,
        online: s.players.length,
        max: 20,
        players: s.players.length ? `[${s.players.map((n) => `'${n}'`).join(", ")}]` : "[]",
        version: s.version,
        server_port: s.server_port,
        started: s.started ? s.started.replace("T", " ").slice(0, 19) : "False",
      });
    }
    m = /^\/action\/(\w+)$/.exec(sub);
    if (m && req.method === "POST") {
      const a = m[1];
      if (a === "start_server") setRunning(s, true);
      else if (a === "stop_server" || a === "kill_server") setRunning(s, false);
      else if (a === "restart_server") (setRunning(s, false), setRunning(s, true));
      else if (a === "backup_server") {
        const id = `backup-${s.backups.length + 1}-${Date.now()}.zip`;
        const snap = path.join(ROOT, ".backups", s.server_id, id);
        fs.mkdirSync(path.dirname(snap), { recursive: true });
        cpDir(s.dir, snap);
        s.backups.push({ backup_id: id, file: id, size: 1024, created: new Date().toISOString(), snap });
      } else return err(res, 400, `Unknown action ${a}`);
      return ok(res, "ok");
    }
    if (sub === "/stdin" && req.method === "POST") {
      const cmd = raw.toString().trim();
      if (!cmd) return err(res, 400, "Empty command");
      s.logs.push(`> ${cmd}`);
      if (/^stop$/i.test(cmd)) setRunning(s, false);
      else if (/^say /i.test(cmd)) s.logs.push(`[${stamp()} INFO]: [Server] ${cmd.slice(4)}`);
      else s.logs.push(`[${stamp()} INFO]: Executed: ${cmd}`);
      return ok(res, "ok");
    }
    if (sub === "/logs" && req.method === "GET") return ok(res, s.logs.slice(-300));

    // Files
    if (sub === "/files" && req.method === "POST") {
      const b = jsonBody();
      const dir = safeJoin(s, b.path === "." ? "" : b.path);
      const rows = fs.readdirSync(dir, { withFileTypes: true }).map((e) => {
        const st = fs.statSync(path.join(dir, e.name));
        return { name: e.name, path: path.posix.join(String(b.path === "." ? "" : b.path), e.name), dir: e.isDirectory(), size: e.isDirectory() ? 0 : st.size, modified: st.mtime.toISOString() };
      });
      return ok(res, rows);
    }
    if (sub === "/files" && req.method === "GET") {
      const file = safeJoin(s, url.searchParams.get("path"));
      if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) return err(res, 404, "File not found");
      return ok(res, fs.readFileSync(file, "utf8"));
    }
    if (sub === "/files" && req.method === "PATCH") {
      const b = jsonBody();
      const file = safeJoin(s, b.path);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, String(b.contents ?? ""));
      return ok(res, "ok");
    }
    if (sub === "/files" && req.method === "PUT") {
      const b = jsonBody();
      fs.mkdirSync(safeJoin(s, b.path ?? path.posix.join(b.parent || "", b.name)), { recursive: true });
      return ok(res, "ok");
    }
    if (sub === "/files" && req.method === "DELETE") {
      const b = jsonBody();
      const target = safeJoin(s, b.filename ?? b.path);
      if (target === s.dir) return err(res, 400, "Refusing to delete the server root");
      fs.rmSync(target, { recursive: true, force: true });
      return ok(res, "ok");
    }
    if (sub === "/files/rename" && req.method === "PATCH") {
      const b = jsonBody();
      const to = safeJoin(s, b.name);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.renameSync(safeJoin(s, b.path), to);
      return ok(res, "ok");
    }
    if (sub === "/files/upload" && req.method === "POST") {
      const mp = parseMultipart(raw, req.headers["content-type"]);
      if (!mp?.file) return err(res, 400, "No file");
      const target = safeJoin(s, mp.fields.path || mp.file.name);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, mp.file.data);
      return ok(res, "ok");
    }

    // Backups
    if (sub === "/backups" && req.method === "GET") return ok(res, s.backups.map(({ snap: _snap, ...b }) => b));
    if (sub === "/backups/restore" && req.method === "POST") {
      const b = jsonBody();
      const found = s.backups.find((x) => x.backup_id === (b.backup_id ?? b.file));
      if (!found) return err(res, 404, "Backup not found");
      cpDir(found.snap, s.dir);
      s.logs.push(`[${stamp()} INFO]: Restored backup ${found.backup_id}`);
      return ok(res, "ok");
    }

    return err(res, 404, `No fake route for ${req.method} ${api}`);
  } catch (e) {
    return err(res, 400, e instanceof Error ? e.message : "Bad request");
  }
});

server.listen(PORT, "0.0.0.0", () => console.log(`[fake-crafty] listening on http://0.0.0.0:${PORT} · servers dir ${ROOT} · token ${TOKEN ? "required" : "any non-empty"}`));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => server.close(() => process.exit(0)));
