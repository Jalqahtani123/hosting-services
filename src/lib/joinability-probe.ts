import "server-only";
import net from "node:net";
import dns from "node:dns";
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

/** A + SRV lookups for <sub>.<suffix> with a hard timeout; null = lookup failed. */
export async function lookupGameDns(fqdn: string): Promise<{ aRecords: string[] | null; srv: { port: number; name: string }[] | null }> {
  const resolver = new dns.promises.Resolver({ timeout: DNS_TIMEOUT_MS, tries: 1 });
  const [a, srv] = await Promise.all([
    withTimeout(resolver.resolve4(fqdn), DNS_TIMEOUT_MS + 250),
    withTimeout(resolver.resolveSrv(`_minecraft._tcp.${fqdn}`), DNS_TIMEOUT_MS + 250),
  ]);
  return { aRecords: a, srv: srv ? srv.map((r) => ({ port: r.port, name: r.name })) : srv };
}

/** Runs TCP + Server List Ping + DNS in parallel against the server's own stored address. */
export async function runProbe(input: { edition: "JAVA" | "BEDROCK"; ip: string | null; port: number | null; fqdn: string | null }): Promise<JoinabilityRaw> {
  const { edition, ip, port, fqdn } = input;
  const canProbe = !!ip && port !== null && edition === "JAVA";
  const [tcp, slp, dnsRes] = await Promise.all([
    canProbe ? tcpProbe(ip, port, PROBE_TIMEOUT_MS) : Promise.resolve(null),
    canProbe ? pingMinecraft(ip, port, PROBE_TIMEOUT_MS) : Promise.resolve(null),
    fqdn ? lookupGameDns(fqdn) : Promise.resolve({ aRecords: [] as string[], srv: [] as { port: number; name: string }[] }),
  ]);
  return { edition, ip, port, tcp, slp, dns: { fqdn, aRecords: fqdn ? dnsRes.aRecords : [], srv: fqdn ? dnsRes.srv : [] } };
}
