import http from "node:http";
import crypto from "node:crypto";
import type { ServerStatus } from "@prisma/client";
import { SOFTWARE_INFO, isProxy, normalizeVelocityVersion, parseListOutput } from "../minecraft";
import { imageJava, proxyMinJava } from "../java";
import { PROXY_CONTAINER_PORT } from "../proxy-config";
import { isRconNoise } from "../console-filter";
import { workingSetMb, type DockerMemoryStats } from "../mem-stats";
import { folderSizeMb } from "../disk";
import { dockerJvmFlags, heapSizing } from "../jvm";
import { resolveServerPaths, serverContainerName, serverDataDir } from "../server-paths";
import { prisma } from "../prisma";
import { classifyLine, emptyTelemetry, ProvisionerError, type LogLine, type ProvisionerAdapter, type ServerWithNode, type Telemetry } from "./types";

/* ───────────── Docker Engine API client (unix socket or tcp) ───────────── */

type DockerResponse = { status: number; body: Buffer };

function target(): { socketPath?: string; host?: string; port?: number } {
  const dh = process.env.DOCKER_HOST ?? "unix:///var/run/docker.sock";
  if (dh.startsWith("unix://")) return { socketPath: dh.slice("unix://".length) };
  const u = new URL(dh.replace(/^tcp:/, "http:"));
  return { host: u.hostname, port: Number(u.port || 2375) };
}

function dockerRequest(method: string, path: string, body?: unknown, timeoutMs = 30_000): Promise<DockerResponse> {
  const payload = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        ...target(),
        method,
        path: `/v1.43${path}`,
        headers: payload ? { "Content-Type": "application/json", "Content-Length": payload.length } : {},
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks) }));
        res.on("error", reject);
      },
    );
    req.on("timeout", () => req.destroy(new Error(`Docker API timeout: ${method} ${path}`)));
    req.on("error", (err) => reject(new ProvisionerError(`Docker Engine unreachable (${err.message}). Is /var/run/docker.sock mounted?`)));
    if (payload) req.write(payload);
    req.end();
  });
}

async function dockerJson<T>(method: string, path: string, body?: unknown, timeoutMs?: number): Promise<T> {
  const res = await dockerRequest(method, path, body, timeoutMs);
  if (res.status >= 400) {
    let msg = res.body.toString();
    try {
      msg = (JSON.parse(msg) as { message?: string }).message ?? msg;
    } catch {
      /* raw text */
    }
    throw new ProvisionerError(`Docker API ${res.status}: ${msg}`);
  }
  if (res.status === 204 || res.body.length === 0) return undefined as T;
  return JSON.parse(res.body.toString()) as T;
}

/** Docker multiplexes stdout/stderr with an 8-byte header per frame when TTY is off. */
export function demuxDockerStream(buf: Buffer): string {
  let out = "";
  let i = 0;
  while (i + 8 <= buf.length) {
    const type = buf[i];
    const size = buf.readUInt32BE(i + 4);
    if (type > 2 || i + 8 + size > buf.length) return buf.toString("utf8"); // not multiplexed
    out += buf.subarray(i + 8, i + 8 + size).toString("utf8");
    i += 8 + size;
  }
  return out;
}

/* ───────────── Container spec ───────────── */

/** Removes a trailing `:tag` (only after the last `/`), so a registry port like `localhost:5000/x:latest` keeps its port. */
export function stripImageTag(image: string): string {
  return image.replace(/:[^/:]*$/, "");
}

function imageFor(server: ServerWithNode): string {
  if (server.software === "BEDROCK") return process.env.DOCKER_BEDROCK_IMAGE ?? "itzg/minecraft-bedrock-server:latest";
  if (isProxy(server.software)) {
    const base = stripImageTag(process.env.DOCKER_PROXY_IMAGE ?? "itzg/mc-proxy");
    // itzg/mc-proxy publishes java8 / java17 / java21 / java25 tags. Never :latest (a moving tag a node may have cached at an older Java):
    // the tag is the stored runtime, raised to what the Velocity version needs and rounded up to a published tag.
    const velocityId = server.software === "VELOCITY" ? normalizeVelocityVersion(server.version) : null;
    const min = proxyMinJava(server.software, velocityId ?? "latest") ?? 8;
    return `${base}:java${imageJava(Math.max(server.javaVersion ?? 21, min))}`;
  }
  // Java runtime picker → itzg image tag (java25 / java21 / java17 / java8). Automatic = :latest.
  if (server.javaVersion) return `${stripImageTag(process.env.DOCKER_JAVA_IMAGE ?? "itzg/minecraft-server")}:java${server.javaVersion}`;
  return process.env.DOCKER_JAVA_IMAGE ?? "itzg/minecraft-server:latest";
}

function containerPort(server: ServerWithNode): string {
  if (server.software === "BEDROCK") return "19132/udp";
  if (isProxy(server.software)) return `${PROXY_CONTAINER_PORT}/tcp`;
  return "25565/tcp";
}

export function rconPassword(serverId: string): string {
  return crypto.createHmac("sha256", process.env.AUTH_SECRET ?? "mc-hosting").update(`rcon:${serverId}`).digest("hex").slice(0, 24);
}

function containerName(server: ServerWithNode) {
  return serverContainerName(server);
}

/**
 * Hard memory cgroup limit in bytes: exactly the purchased RAM, never more. The JVM heap (-Xmx / MAX_MEMORY) is only 80% of
 * it (see heapSizing), so metaspace, Netty buffers and thread stacks fit under the limit without an exit-137 OOM kill.
 */
export function dockerMemoryBytes(ramGb: number): number {
  return Math.round(ramGb * 1024 ** 3);
}

/** HostConfig.NanoCpus = vcpuCount × 1e9 (falls back to cpuCores for servers created before vcpuCount existed). */
export function dockerNanoCpus(server: { vcpuCount?: number | null; cpuCores: number }): number {
  return Math.max(1, server.vcpuCount ?? server.cpuCores) * 1_000_000_000;
}

/** Minimum gap between RCON polls of one server (keeps "Thread RCON Client started" off its console). */
export const RCON_POLL_MS = 12_000;
const rconCache = new Map<string, { at: number; data: Pick<Telemetry, "players" | "maxPlayers" | "playerNames" | "tps"> }>();

/** TPS from `tps` ("TPS from last 1m, 5m, 15m: 20.0, …") or vanilla `tick query` ("Average time per tick: 3.2ms"). null = unknown. */
export function parseTps(out: string): number | null {
  const clean = out.replace(/§./g, "").replace(/\x1b\[[0-9;]*m/g, "");
  const tps = clean.match(/TPS[^:]*:\s*\*?([\d.]+)/i);
  if (tps && Number.isFinite(Number(tps[1]))) return Math.min(20, Number(tps[1]));
  const mspt = clean.match(/Average time per tick:\s*([\d.]+)\s*ms/i);
  if (mspt && Number(mspt[1]) > 0) return Math.round(Math.min(20, 1000 / Math.max(50, Number(mspt[1]))) * 10) / 10 || null;
  return null;
}

export const LOG_CONFIG = { Type: "json-file", Config: { "max-size": "10m", "max-file": "3" } } as const;

export function buildContainerSpec(server: ServerWithNode) {
  const info = SOFTWARE_INFO[server.software];
  const items = Array.isArray(server.preset?.items) ? (server.preset!.items as { kind?: string; modrinth?: string; url?: string }[]) : [];
  const modrinth = items.filter((i) => (i.kind === "PLUGIN" || i.kind === "MOD") && i.modrinth).map((i) => i.modrinth!);
  const urls = items.filter((i) => i.kind === "PLUGIN" && i.url).map((i) => i.url!);
  const modUrls = items.filter((i) => i.kind === "MOD" && i.url).map((i) => i.url!);

  const env: string[] = [...(info.kind === "proxy" ? [] : ["EULA=TRUE"]), `TZ=${process.env.SERVER_TZ ?? "Asia/Qatar"}`];
  if (info.kind === "bedrock") {
    // itzg/minecraft-bedrock-server: server.properties is derived from these on every boot.
    env.push(`VERSION=${server.version}`, `SERVER_NAME=${server.name.replace(/[\r\n;]/g, " ")}`);
    if (server.maxPlayers) env.push(`MAX_PLAYERS=${server.maxPlayers}`);
  } else if (info.kind === "proxy") {
    // itzg/mc-proxy TYPE values (README): BUNGEECORD | WATERFALL | VELOCITY | CUSTOM. No EULA, RCON or server.properties here.
    const heap = heapSizing(server.ramGb, "proxy");
    env.push(`TYPE=${info.dockerType}`, `INIT_MEMORY=${heap.init}`, `MAX_MEMORY=${heap.max}`);
    // The image runs the newest stable Velocity unless VELOCITY_VERSION is set, so send the version the customer picked.
    const velocityId = server.software === "VELOCITY" ? normalizeVelocityVersion(server.version) : null;
    if (velocityId) env.push(`VELOCITY_VERSION=${velocityId}`);
  } else {
    const heap = heapSizing(server.ramGb, "server");
    env.push(
      `TYPE=${info.dockerType}`,
      `VERSION=${server.version}`,
      // Start small and grow on demand up to 80% of the plan; the container limit is the full plan (see dockerMemoryBytes).
      `INIT_MEMORY=${heap.init}`,
      `MAX_MEMORY=${heap.max}`,
      // The panel's visual editor owns server.properties; don't let env vars overwrite it.
      "SKIP_SERVER_PROPERTIES=true",
      "ENABLE_RCON=true",
      `RCON_PASSWORD=${rconPassword(server.id)}`,
    );
    // Aikar's flags go through JVM_XX_OPTS (not USE_AIKAR_FLAGS, whose list always carries AlwaysPreTouch).
    const allFlags = dockerJvmFlags(server.jvmPreset, server.customJvmArgs, heap.maxMb);
    const xx = allFlags.filter((f) => f.startsWith("-XX:"));
    const sysProps = allFlags.filter((f) => !f.startsWith("-XX:"));
    // The JVM sizes its GC / compiler thread pools from the host's cores unless told otherwise; pin it to the purchased vCPUs.
    if (!xx.some((f) => f.startsWith("-XX:ActiveProcessorCount="))) xx.push(`-XX:ActiveProcessorCount=${Math.max(1, server.vcpuCount ?? server.cpuCores)}`);
    if (xx.length) env.push(`JVM_XX_OPTS=${xx.join(" ")}`);
    if (sysProps.length) env.push(`JVM_OPTS=${sysProps.join(" ")}`);
    if (modrinth.length) env.push(`MODRINTH_PROJECTS=${modrinth.join(",")}`);
    if (urls.length) env.push(`PLUGINS=${urls.join(",")}`);
    if (modUrls.length) env.push(`MODS=${modUrls.join(",")}`);
  }

  const port = containerPort(server);
  // Hard memory cgroup limit = the purchased plan size, no headroom above it (see dockerMemoryBytes); vCPU limit = the enforced
  // vCPU count (legacy rows fall back to cpuCores).
  const memBytes = dockerMemoryBytes(server.ramGb);
  // Bedrock / PE via GeyserMC: Geyser listens on UDP 19132 inside the container and is published on the
  // server's paired Bedrock port (BEDROCK_PORT_RANGE_START + offset); older servers fall back to the Java port.
  const bedrock = server.bedrockEnabled && info.kind === "server";
  // A native Bedrock server publishes ONLY its UDP port: the pool's 19160–19259 allocation (bedrockPort).
  const nativeBedrockHostPort = String(server.bedrockPort ?? server.port ?? 19132);
  const exposed: Record<string, object> = { [port]: {}, ...(bedrock ? { "19132/udp": {} } : {}) };
  const bindings: Record<string, { HostIp: string; HostPort: string }[]> = {
    // HostIp 0.0.0.0: reachable from the LAN and the internet, never bound to one interface.
    [port]: [{ HostIp: "0.0.0.0", HostPort: info.kind === "bedrock" ? nativeBedrockHostPort : String(server.port ?? 25565) }],
    ...(bedrock ? { "19132/udp": [{ HostIp: "0.0.0.0", HostPort: String(server.bedrockPort ?? server.port ?? 25565) }] } : {}),
  };
  return {
    Image: imageFor(server),
    Env: env,
    Tty: false,
    OpenStdin: true,
    Labels: { "mc-hosting.server-id": server.id, "mc-hosting.owner": server.ownerId, ...(server.slug ? { "mc-hosting.slug": server.slug } : {}) },
    ExposedPorts: exposed,
    HostConfig: {
      // itzg/mc-proxy keeps its config and working directory in /server; the game-server images use /data.
      Binds: [`${resolveServerPaths(server).hostDataDir}:${info.kind === "proxy" ? "/server" : "/data"}`],
      PortBindings: bindings,
      // Plain bridge networking with explicit public resolvers: online-mode servers must reach sessionserver.mojang.com
      // immediately, even when the host's own resolver is a LAN router or a stub that containers cannot use.
      NetworkMode: "bridge",
      Dns: ["1.1.1.1", "8.8.8.8"],
      Memory: memBytes,
      MemorySwap: memBytes,
      NanoCpus: dockerNanoCpus(server),
      // Customer servers are standalone containers, not part of the panel's compose project. unless-stopped keeps them up
      // when mc-host-web restarts, updates or crashes, and brings them back after a host reboot. Only an explicit stop keeps one down.
      RestartPolicy: { Name: "unless-stopped" },
      // Runaway server logs must never fill the host disk: 3 files of 10 MB per container.
      LogConfig: LOG_CONFIG,
    },
  };
}

async function ensureImage(image: string) {
  const tagMatch = /:([^/:]*)$/.exec(image);
  const repo = stripImageTag(image);
  const tag = tagMatch?.[1] || "latest";
  const exists = await dockerRequest("GET", `/images/${encodeURIComponent(image)}/json`);
  if (exists.status === 200) return;
  // Pull streams progress JSON; we wait for the stream to finish (up to 10 minutes).
  const res = await dockerRequest("POST", `/images/create?fromImage=${encodeURIComponent(repo)}&tag=${encodeURIComponent(tag)}`, undefined, 600_000);
  if (res.status >= 400) throw new ProvisionerError(`Failed to pull ${image}: ${res.body.toString().slice(0, 300)}`);
}

async function createContainer(server: ServerWithNode): Promise<string> {
  const spec = buildContainerSpec(server);
  await ensureImage(spec.Image);
  const name = containerName(server);
  // Remove a stale container with the same name (e.g. after a failed install)
  await dockerRequest("DELETE", `/containers/${name}?force=true`);
  const created = await dockerJson<{ Id: string }>("POST", `/containers/create?name=${name}`, spec);
  return created.Id;
}

type Inspect = { State: { Status: string; Running: boolean; StartedAt: string; ExitCode: number; OOMKilled: boolean } };

function mapState(st: Inspect["State"]): ServerStatus {
  switch (st.Status) {
    case "running":
      return "RUNNING";
    case "restarting":
      // restart policy kicked in: a non-zero exit means the server is crash-looping
      return st.ExitCode !== 0 ? "CRASHED" : "STARTING";
    case "created":
    case "exited":
      return st.ExitCode !== 0 && st.ExitCode !== 143 && st.ExitCode !== 137 ? "CRASHED" : "STOPPED";
    case "dead":
      return "CRASHED";
    default:
      return "STOPPED";
  }
}

function idOf(server: ServerWithNode): string {
  if (!server.containerId) throw new ProvisionerError("Server has no container yet, reinstall it from the admin panel.");
  return server.containerId;
}

async function exec(containerId: string, cmd: string[]): Promise<string> {
  const ex = await dockerJson<{ Id: string }>("POST", `/containers/${containerId}/exec`, { AttachStdout: true, AttachStderr: true, Cmd: cmd });
  const res = await dockerRequest("POST", `/exec/${ex.Id}/start`, { Detach: false, Tty: false }, 15_000);
  return demuxDockerStream(res.body);
}

export const dockerAdapter: ProvisionerAdapter = {
  kind: "DOCKER",

  async install(server) {
    const containerId = await createContainer(server);
    return { containerId };
  },

  async power(server, action) {
    let id = idOf(server);
    // Containers created before the explicit DNS / bridge settings cannot reach the Mojang session servers on some hosts.
    // The data folder is a bind mount, so recreating the container on start / restart keeps every file.
    if (action === "start" || action === "restart") {
      const info = await dockerRequest("GET", `/containers/${id}/json`, undefined, 5000).catch(() => null);
      if (info && info.status === 200) {
        const hc = (JSON.parse(info.body.toString()) as { HostConfig?: { Dns?: string[] | null } }).HostConfig;
        if (!hc?.Dns?.length) {
          if (action === "restart") await dockerRequest("POST", `/containers/${id}/stop?t=45`, undefined, 90_000);
          id = await createContainer(server);
          await prisma.server.update({ where: { id: server.id }, data: { containerId: id } });
          action = "start";
        }
      }
    }
    const map = { start: "start", stop: "stop?t=45", restart: "restart?t=45", kill: "kill" } as const;
    let res = await dockerRequest("POST", `/containers/${id}/${map[action]}`, undefined, 90_000);
    if (res.status === 404) {
      // Container was removed outside the panel (e.g. ZimaOS UI): stop/kill is a no-op, start re-creates it.
      if (action === "stop" || action === "kill") return "STOPPED";
      id = await createContainer(server);
      await prisma.server.update({ where: { id: server.id }, data: { containerId: id } });
      res = await dockerRequest("POST", `/containers/${id}/start`, undefined, 90_000);
    }
    if (res.status >= 400 && res.status !== 304) throw new ProvisionerError(`Docker ${action} failed: ${res.body.toString().slice(0, 200)}`);
    const inspect = await dockerJson<Inspect>("GET", `/containers/${id}/json`);
    if (action === "start" || action === "restart") return inspect.State.Running ? "STARTING" : mapState(inspect.State);
    return mapState(inspect.State);
  },

  async telemetry(server): Promise<Telemetry> {
    const id = idOf(server);
    const raw = await dockerRequest("GET", `/containers/${id}/json`);
    if (raw.status === 404) {
      return emptyTelemetry("STOPPED", server.ramGb);
    }
    const inspect = JSON.parse(raw.body.toString()) as Inspect;
    const status = mapState(inspect.State);
    const base: Telemetry = {
      status,
      cpuPercent: 0,
      memoryMb: 0,
      memoryLimitMb: server.ramGb * 1024,
      tps: null,
      players: 0,
      maxPlayers: 0,
      playerNames: [],
      uptimeSec: inspect.State.Running ? Math.floor((Date.now() - new Date(inspect.State.StartedAt).getTime()) / 1000) : 0,
      diskMb: await folderSizeMb(serverDataDir(server)),
      netRxBytes: null,
      netTxBytes: null,
      at: Date.now(),
    };
    if (!inspect.State.Running) return base;
    type Stats = {
      cpu_stats: { cpu_usage: { total_usage: number }; system_cpu_usage: number; online_cpus: number };
      precpu_stats: { cpu_usage: { total_usage: number }; system_cpu_usage: number };
      memory_stats: DockerMemoryStats;
      networks?: Record<string, { rx_bytes: number; tx_bytes: number }>;
    };
    const stats = await dockerJson<Stats>("GET", `/containers/${id}/stats?stream=false`, undefined, 15_000);
    const cpuDelta = (stats.cpu_stats?.cpu_usage?.total_usage ?? 0) - (stats.precpu_stats?.cpu_usage?.total_usage ?? 0);
    const sysDelta = (stats.cpu_stats?.system_cpu_usage ?? 0) - (stats.precpu_stats?.system_cpu_usage ?? 0);
    base.cpuPercent = sysDelta > 0 ? Math.round((cpuDelta / sysDelta) * (stats.cpu_stats.online_cpus || 1) * 1000) / 10 : 0;
    base.memoryMb = workingSetMb(stats.memory_stats, server.ramGb);
    const nets = Object.values(stats.networks ?? {});
    if (nets.length) {
      base.netRxBytes = nets.reduce((a, n) => a + (n.rx_bytes ?? 0), 0);
      base.netTxBytes = nets.reduce((a, n) => a + (n.tx_bytes ?? 0), 0);
    }
    // Player list + TPS over RCON (itzg images ship rcon-cli). Every rcon-cli call opens a connection that the server
    // logs, so results are cached per server and re-polled at most every RCON_POLL_MS. Fails quietly while the server boots.
    if (server.software !== "BEDROCK" && !isProxy(server.software)) {
      const cached = rconCache.get(server.id);
      if (cached && Date.now() - cached.at < RCON_POLL_MS) {
        Object.assign(base, cached.data);
        return base;
      }
      try {
        const rcon = ["rcon-cli", "--port", "25575", "--password", rconPassword(server.id)];
        const list = parseListOutput(await exec(id, [...rcon, "list"]));
        if (list) {
          base.players = list.online;
          base.maxPlayers = list.max;
          base.playerNames = list.names;
          // One TPS probe covers Paper/Spigot/Purpur (`tps`) and vanilla 1.21+ (`tick query`); a fresh container may need a moment.
          base.tps = parseTps(await exec(id, [...rcon, "tps"]));
          if (base.tps === null) base.tps = parseTps(await exec(id, [...rcon, "tick", "query"]));
          rconCache.set(server.id, { at: Date.now(), data: { players: base.players, maxPlayers: base.maxPlayers, playerNames: base.playerNames, tps: base.tps } });
        }
      } catch {
        /* server still booting */
      }
    }
    return base;
  },

  async logs(server, since) {
    const id = idOf(server);
    const sinceSec = since > 0 ? Math.floor(since / 1000) : 0;
    const res = await dockerRequest("GET", `/containers/${id}/logs?stdout=1&stderr=1&timestamps=1&tail=300${sinceSec ? `&since=${sinceSec}` : ""}`);
    if (res.status >= 400) return [];
    const lines: LogLine[] = [];
    let last = since;
    for (const raw of demuxDockerStream(res.body).split("\n")) {
      if (!raw.trim()) continue;
      const sp = raw.indexOf(" ");
      const ts = Date.parse(raw.slice(0, sp));
      const text = raw.slice(sp + 1).replace(/\x1b\[[0-9;]*m/g, "");
      // Docker's `since` has whole-second granularity, so it re-sends lines already delivered: skip anything not newer than the cursor.
      if (Number.isNaN(ts) || ts <= since) continue;
      if (isRconNoise(text)) continue;
      // keep ordering strictly increasing so the client can page with `since`
      const t = Math.max(ts, last + 1);
      last = t;
      lines.push({ ts: t, text, level: classifyLine(text) });
    }
    return lines;
  },

  async command(server, command) {
    const id = idOf(server);
    const cmd = command.replace(/^\//, "").trim();
    if (isProxy(server.software)) throw new ProvisionerError("Proxies do not accept remote console commands.");
    if (server.software === "BEDROCK") {
      await exec(id, ["send-command", cmd]);
      return;
    }
    const out = await exec(id, ["rcon-cli", "--port", "25575", "--password", rconPassword(server.id), cmd]);
    if (/connection refused|dial tcp/i.test(out)) throw new ProvisionerError("RCON not ready yet, wait for the server to finish starting.");
  },

  async applyStartup(server) {
    const wasRunning = server.containerId
      ? (await dockerJson<Inspect>("GET", `/containers/${server.containerId}/json`).catch(() => null))?.State.Running
      : false;
    const containerId = await createContainer(server);
    if (wasRunning) await dockerRequest("POST", `/containers/${containerId}/start`);
    return { containerId };
  },

  async destroy(server) {
    // Stop gracefully first so the world is saved, then remove (by id, or by the permanent name when the id was never stored).
    const ref = server.containerId ?? containerName(server);
    await dockerRequest("POST", `/containers/${ref}/stop?t=45`, undefined, 90_000).catch(() => undefined);
    await dockerRequest("DELETE", `/containers/${ref}?force=true`);
  },
};

export async function dockerPing(): Promise<boolean> {
  try {
    const res = await dockerRequest("GET", "/_ping", undefined, 3000);
    return res.status === 200;
  } catch {
    return false;
  }
}

/** Host ports published by running containers (TCP + UDP) — used by the multi-source port scanner. */
export async function dockerPublishedPorts(): Promise<{ id: string; name: string; tcp: number[]; udp: number[] }[]> {
  const list = await dockerJson<{ Id?: string; Names?: string[]; Ports?: { PublicPort?: number; Type?: string }[] }[]>("GET", "/containers/json", undefined, 3000);
  return list.map((c) => ({
    id: c.Id ?? "",
    name: (c.Names?.[0] ?? "").replace(/^\//, ""),
    tcp: [...new Set((c.Ports ?? []).filter((p) => p.PublicPort && p.Type === "tcp").map((p) => p.PublicPort!))],
    udp: [...new Set((c.Ports ?? []).filter((p) => p.PublicPort && p.Type === "udp").map((p) => p.PublicPort!))],
  }));
}

/**
 * Older servers were created with restart policy "no". Switch every panel-managed container to unless-stopped
 * (a live update: nothing restarts). Safe to run on every start.
 */
export async function ensureRestartPolicies(): Promise<number> {
  const list = await dockerJson<{ Id: string; Labels?: Record<string, string> }[]>(
    "GET",
    `/containers/json?all=true&filters=${encodeURIComponent(JSON.stringify({ label: ["mc-hosting.server-id"] }))}`,
    undefined,
    5000,
  );
  let changed = 0;
  for (const c of list) {
    const info = await dockerJson<{ HostConfig?: { RestartPolicy?: { Name?: string } } }>("GET", `/containers/${c.Id}/json`, undefined, 5000);
    if (info.HostConfig?.RestartPolicy?.Name === "unless-stopped") continue;
    const res = await dockerRequest("POST", `/containers/${c.Id}/update`, { RestartPolicy: { Name: "unless-stopped" } }, 10_000);
    if (res.status < 300) changed++;
  }
  return changed;
}
