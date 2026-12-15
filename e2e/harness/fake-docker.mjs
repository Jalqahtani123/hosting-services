// Docker Engine API stand-in (the subset src/lib/provisioner/docker.ts + port-scan use). Containers live in memory;
// every create request body is recorded and exposed at GET /__test/containers. Starting a Minecraft container opens a
// REAL Server List Ping responder on the published host port (fake-mc.mjs); stop / kill / remove closes it.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { readProperties, startMinecraftPing } from "./fake-mc.mjs";

const MC_PORTS = ["25565/tcp", "25577/tcp"];

function mux(text, type = 1) {
  const body = Buffer.from(text, "utf8");
  const head = Buffer.alloc(8);
  head[0] = type;
  head.writeUInt32BE(body.length, 4);
  return Buffer.concat([head, body]);
}

export function startFakeDocker({ port = 23750 } = {}) {
  /** @type {Map<string, any>} */
  const containers = new Map();
  /** @type {Map<string, {cid: string, cmd: string[]}>} */
  const execs = new Map();
  const pulled = new Set();
  const json = (res, status, body) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };
  const empty = (res, status) => {
    res.writeHead(status);
    res.end();
  };
  const find = (ref) => {
    const d = decodeURIComponent(ref);
    if (containers.has(d)) return containers.get(d);
    for (const c of containers.values()) if (c.name === d.replace(/^\//, "") || c.id.startsWith(d)) return c;
    return null;
  };
  const dataDir = (c) => {
    const bind = (c.body?.HostConfig?.Binds ?? []).find((b) => b.endsWith(":/data"));
    return bind ? bind.slice(0, -":/data".length) : null;
  };
  const maxPlayers = (c) => Number(readProperties(dataDir(c) ?? "/nonexistent")["max-players"] ?? 20);
  const addLog = (c, text) => c.logs.push({ at: new Date(), text });

  async function closeListener(c) {
    const l = c.listener;
    c.listener = null;
    if (l) await l.close();
  }

  async function startContainer(c) {
    if (c.running) return null;
    const dir = dataDir(c);
    if (dir) {
      fs.mkdirSync(dir, { recursive: true });
      const props = path.join(dir, "server.properties");
      if (!fs.existsSync(props)) fs.writeFileSync(props, "#Minecraft server properties\nmotd=A Minecraft Server\nmax-players=20\nserver-port=25565\nonline-mode=true\n");
    }
    const bindings = c.body?.HostConfig?.PortBindings ?? {};
    const javaKey = MC_PORTS.find((k) => bindings[k]);
    if (javaKey && dir) {
      const hostPort = Number(bindings[javaKey][0]?.HostPort);
      for (const o of containers.values()) {
        if (o !== c && o.running && o.hostPorts.includes(hostPort)) return `driver failed programming external connectivity: Bind for 0.0.0.0:${hostPort} failed: port is already allocated`;
      }
      try {
        c.listener = await startMinecraftPing({ port: hostPort, dir, version: (c.body.Env ?? []).find((e) => e.startsWith("VERSION="))?.slice(8) });
      } catch (e) {
        return `driver failed programming external connectivity: Bind for 0.0.0.0:${hostPort} failed: ${e.code ?? e.message}`;
      }
    }
    c.hostPorts = Object.values(bindings).flat().map((b) => Number(b.HostPort));
    c.running = true;
    c.status = "running";
    c.exitCode = 0;
    c.startedAt = new Date();
    addLog(c, "[Server thread/INFO]: Starting minecraft server version 1.21.11");
    addLog(c, `[Server thread/INFO]: Done (3.214s)! For help, type "help"`);
    return null;
  }

  async function stopContainer(c, code) {
    await closeListener(c);
    if (c.running) addLog(c, "[Server thread/INFO]: Stopping server");
    c.running = false;
    c.status = "exited";
    c.exitCode = code;
    c.hostPorts = c.hostPorts ?? [];
  }

  async function removeContainer(c) {
    await closeListener(c);
    containers.delete(c.id);
  }

  function rcon(c, args) {
    const cmd = args.slice(4).join(" "); // rcon-cli --port N --password PW <command...>
    const [verb, ...rest] = cmd.split(" ");
    if (verb === "list") return `There are 0 of a max of ${maxPlayers(c)} players online:`;
    if (verb === "tps") return "§6TPS from last 1m, 5m, 15m: §a*20.0, §a*20.0, §a*20.0";
    if (verb === "op") {
      addLog(c, `[Server thread/INFO]: [Rcon: Made ${rest[0]} a server operator]`);
      return `Made ${rest[0]} a server operator`;
    }
    if (verb === "say") {
      addLog(c, `[Server thread/INFO]: [Rcon] ${rest.join(" ")}`);
      return "";
    }
    addLog(c, `[Server thread/INFO]: [Rcon: ${cmd}]`);
    return `Executed: ${cmd}`;
  }

  const server = http.createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    const chunks = [];
    req.on("data", (d) => chunks.push(d));
    req.on("end", async () => {
      try {
        let body = {};
        if (chunks.length) {
          try {
            body = JSON.parse(Buffer.concat(chunks).toString());
          } catch {
            body = {};
          }
        }
        if (u.pathname === "/__test/containers") {
          return json(res, 200, [...containers.values()].map((c) => ({ id: c.id, name: c.name, image: c.body.Image, status: c.status, running: c.running, env: c.body.Env, hostConfig: c.body.HostConfig, labels: c.body.Labels, createBody: c.body, dataDir: dataDir(c), commands: c.commands })));
        }
        if (u.pathname === "/__test/creates") return json(res, 200, creates);
        if (u.pathname === "/__test/reset") {
          for (const c of [...containers.values()]) await removeContainer(c);
          creates.length = 0;
          return json(res, 200, { ok: true });
        }
        const p = u.pathname.replace(/^\/v[\d.]+/, "");
        const m = req.method;
        if (p === "/_ping") return (res.writeHead(200, { "Content-Type": "text/plain" }), res.end("OK"));
        if (p === "/version") return json(res, 200, { Version: "27.0.0-fake", ApiVersion: "1.43" });
        if (p === "/info") return json(res, 200, { Containers: containers.size, ServerVersion: "27.0.0-fake", NCPU: 12, MemTotal: 32 * 1024 ** 3 });
        let r;
        if ((r = /^\/images\/(.+)\/json$/.exec(p))) {
          const name = decodeURIComponent(r[1]);
          return pulled.has(name) || name.startsWith("itzg/") ? json(res, 200, { Id: "sha256:fake", RepoTags: [name] }) : json(res, 404, { message: `No such image: ${name}` });
        }
        if (p === "/images/create" && m === "POST") {
          pulled.add(`${u.searchParams.get("fromImage")}:${u.searchParams.get("tag") ?? "latest"}`);
          res.writeHead(200, { "Content-Type": "application/json" });
          return res.end(JSON.stringify({ status: "Download complete" }) + "\n");
        }
        if (p === "/containers/json") {
          return json(
            res,
            200,
            [...containers.values()]
              .filter((c) => c.running)
              .map((c) => ({
                Id: c.id,
                Names: [`/${c.name}`],
                State: "running",
                Ports: Object.entries(c.body.HostConfig?.PortBindings ?? {}).flatMap(([k, v]) => v.map((b) => ({ IP: "0.0.0.0", PrivatePort: Number(k.split("/")[0]), PublicPort: Number(b.HostPort), Type: k.split("/")[1] }))),
              })),
          );
        }
        if (p === "/containers/create" && m === "POST") {
          const name = u.searchParams.get("name") ?? `fake_${crypto.randomBytes(4).toString("hex")}`;
          if ([...containers.values()].some((c) => c.name === name)) return json(res, 409, { message: `Conflict. The container name "/${name}" is already in use.` });
          const c = { id: crypto.randomBytes(32).toString("hex"), name, body, running: false, status: "created", exitCode: 0, startedAt: null, logs: [], commands: [], listener: null, hostPorts: [] };
          containers.set(c.id, c);
          creates.push({ name, ...body });
          return json(res, 201, { Id: c.id, Warnings: [] });
        }
        if ((r = /^\/exec\/([^/]+)\/start$/.exec(p)) && m === "POST") {
          const ex = execs.get(r[1]);
          const c = ex && containers.get(ex.cid);
          if (!c) return json(res, 404, { message: "No such exec instance" });
          if (!c.running) return json(res, 409, { message: `Container ${c.id} is not running` });
          const out = rcon(c, ex.cmd.slice(ex.cmd.indexOf("rcon-cli") + 1));
          c.commands.push(ex.cmd.join(" "));
          res.writeHead(200, { "Content-Type": "application/vnd.docker.raw-stream" });
          return res.end(mux(out + "\n"));
        }
        if ((r = /^\/containers\/([^/]+)(?:\/(\w+))?$/.exec(p))) {
          const c = find(r[1]);
          const act = r[2];
          if (!c) return json(res, 404, { message: `No such container: ${r[1]}` });
          if (!act && m === "DELETE") {
            await removeContainer(c);
            return empty(res, 204);
          }
          if (act === "json") {
            return json(res, 200, { Id: c.id, Name: `/${c.name}`, Config: c.body, HostConfig: c.body.HostConfig, State: { Status: c.status, Running: c.running, StartedAt: (c.startedAt ?? new Date(0)).toISOString(), ExitCode: c.exitCode, OOMKilled: false } });
          }
          if (act === "start" && m === "POST") {
            if (c.running) return empty(res, 304);
            const e = await startContainer(c);
            return e ? json(res, 500, { message: e }) : empty(res, 204);
          }
          if (act === "stop" && m === "POST") {
            if (!c.running) return empty(res, 304);
            await stopContainer(c, 0);
            return empty(res, 204);
          }
          if (act === "kill" && m === "POST") {
            if (!c.running) return json(res, 409, { message: `Container ${c.id} is not running` });
            await stopContainer(c, 137);
            return empty(res, 204);
          }
          if (act === "restart" && m === "POST") {
            await stopContainer(c, 0);
            const e = await startContainer(c);
            return e ? json(res, 500, { message: e }) : empty(res, 204);
          }
          if (act === "stats") {
            if (!c.running) return json(res, 200, {});
            return json(res, 200, {
              cpu_stats: { cpu_usage: { total_usage: 600_000_000 }, system_cpu_usage: 20_000_000_000, online_cpus: 2 },
              precpu_stats: { cpu_usage: { total_usage: 500_000_000 }, system_cpu_usage: 19_000_000_000 },
              memory_stats: { usage: 1_250 * 1024 * 1024, limit: 4 * 1024 ** 3, stats: { inactive_file: 50 * 1024 * 1024 } },
              networks: { eth0: { rx_bytes: 12_345, tx_bytes: 6_789 } },
            });
          }
          if (act === "logs") {
            const since = Number(u.searchParams.get("since") || 0) * 1000;
            const text = c.logs.filter((l) => l.at.getTime() > since).map((l) => `${l.at.toISOString().replace("Z", "000000Z")} ${l.text}\n`).join("");
            res.writeHead(200, { "Content-Type": "application/vnd.docker.raw-stream" });
            return res.end(text ? mux(text) : Buffer.alloc(0));
          }
          if (act === "exec" && m === "POST") {
            const id = crypto.randomBytes(16).toString("hex");
            execs.set(id, { cid: c.id, cmd: body.Cmd ?? [] });
            return json(res, 201, { Id: id });
          }
        }
        json(res, 404, { message: `fake-docker: unhandled ${m} ${p}` });
      } catch (e) {
        json(res, 500, { message: `fake-docker error: ${e?.stack ?? e}` });
      }
    });
  });
  const creates = [];
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () =>
      resolve({
        port,
        close: async () => {
          for (const c of [...containers.values()]) await removeContainer(c);
          await new Promise((r) => server.close(() => r()));
        },
      }),
    );
  });
}
