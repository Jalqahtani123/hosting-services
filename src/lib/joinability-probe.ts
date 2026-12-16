import "server-only";
import net from "node:net";
import dns from "node:dns";
import fs from "node:fs";
import { pingMinecraft } from "./network-ping";
import type { JoinabilityRaw } from "./joinability";

/** Hard cap for every network step of the probe. */
export const PROBE_TIMEOUT_MS = 4_000;
const DNS_TIMEOUT_MS = 3_000;

/** Plain TCP connect with latency. Only ever called with a server's stored ip:port. */
export function tcpProbe(host: string, port: number, timeoutMs = PROBE_TIMEOUT_MS): Promise<{ ok: boolean; latencyMs: number | null }> {
  return new Promise((resolve) => {
    const started = Date.now();
    let done = false;
    const socket = net.connect({ host, port });
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve({ ok, latencyMs: ok ? Math.max(1, Date.now() - started) : null });
    };
    socket.setTimeout(timeoutMs, () => finish(false));
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
  });
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([p.catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), ms).unref?.())]);
}

type CfRec = { type: string; name: string; content?: string; data?: { port?: number; target?: string } };

/**
 * Test harness only: when CLOUDFLARE_API_BASE points at a stand-in, public DNS cannot see the records the panel just wrote,
 * so the DNS step reads them back from that API instead (same A / SRV shape a resolver returns).
 */
async function lookupViaCloudflareApi(fqdn: string): Promise<{ aRecords: string[] | null; srv: { port: number; name: string }[] | null }> {
  const base = process.env.CLOUDFLARE_API_BASE!;
  const list = async (type: string, name: string) => {
    const res = await fetch(`${base}/zones/${process.env.CLOUDFLARE_ZONE_ID}/dns_records?type=${type}&name=${encodeURIComponent(name)}`, { headers: { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` }, signal: AbortSignal.timeout(DNS_TIMEOUT_MS) });
    const json = (await res.json()) as { success?: boolean; result?: CfRec[] };
    return json.success ? json.result ?? [] : null;
  };
  const [a, srv] = await Promise.all([list("A", fqdn).catch(() => null), list("SRV", `_minecraft._tcp.${fqdn}`).catch(() => null)]);
  return { aRecords: a ? a.map((r) => r.content ?? "") : null, srv: srv ? srv.map((r) => ({ port: r.data?.port ?? 0, name: r.data?.target ?? "" })) : null };
}

/** A + SRV lookups for <sub>.<suffix> with a hard timeout; null = lookup failed. */
export async function lookupGameDns(fqdn: string): Promise<{ aRecords: string[] | null; srv: { port: number; name: string }[] | null }> {
  if (process.env.CLOUDFLARE_API_BASE) return lookupViaCloudflareApi(fqdn);
  const resolver = new dns.promises.Resolver({ timeout: DNS_TIMEOUT_MS, tries: 1 });
  const [a, srv] = await Promise.all([
    withTimeout(resolver.resolve4(fqdn), DNS_TIMEOUT_MS + 250),
    withTimeout(resolver.resolveSrv(`_minecraft._tcp.${fqdn}`), DNS_TIMEOUT_MS + 250),
  ]);
  return { aRecords: a, srv: srv ? srv.map((r) => ({ port: r.port, name: r.name })) : srv };
}

/**
 * Default gateway of this container (the Docker host). A server published on the host is reachable there even when the
 * router has no NAT loopback, which is why probing only the public IP reports a healthy server as "can't join".
 */
export function hostGatewayIp(routeTable = ""): string | null {
  try {
    const text = routeTable || fs.readFileSync("/proc/net/route", "utf8");
    for (const line of text.split("\n").slice(1)) {
      const [, dest, gw] = line.trim().split(/\s+/);
      if (dest === "00000000" && gw && gw !== "00000000") return gw.match(/../g)!.reverse().map((h) => parseInt(h, 16)).join(".");
    }
  } catch {
    /* not on Linux */
  }
  return null;
}

/** Runs TCP + Server List Ping + DNS in parallel against the server's own stored address. */
export async function runProbe(input: { edition: "JAVA" | "BEDROCK"; ip: string | null; port: number | null; fqdn: string | null }): Promise<JoinabilityRaw> {
  const { edition, ip, port, fqdn } = input;
  const canProbe = !!ip && port !== null && edition === "JAVA";
  // PROBE_TARGET_HOST (test harness only) redirects the TCP / ping dial, e.g. to 127.0.0.1 when the public IP is unreachable.
  const dial = process.env.PROBE_TARGET_HOST?.trim() || ip;
  let [tcp, slp, dnsRes] = await Promise.all([
    canProbe && dial ? tcpProbe(dial, port, PROBE_TIMEOUT_MS) : Promise.resolve(null),
    canProbe && dial ? pingMinecraft(dial, port, PROBE_TIMEOUT_MS) : Promise.resolve(null),
    fqdn ? lookupGameDns(fqdn) : Promise.resolve({ aRecords: [] as string[], srv: [] as { port: number; name: string }[] }),
  ]);
  // No NAT loopback from inside the host's network: retry through the Docker host before calling a running server offline.
  if (canProbe && !process.env.PROBE_TARGET_HOST && !(tcp?.ok && slp)) {
    const gw = hostGatewayIp();
    if (gw) {
      const [t2, s2] = await Promise.all([tcpProbe(gw, port, PROBE_TIMEOUT_MS), pingMinecraft(gw, port, PROBE_TIMEOUT_MS)]);
      if (t2.ok) {
        tcp = tcp?.ok ? tcp : t2;
        slp = slp ?? s2;
      }
    }
  }
  return { edition, ip, port, tcp, slp, dns: { fqdn, aRecords: fqdn ? dnsRes.aRecords : [], srv: fqdn ? dnsRes.srv : [] } };
}
