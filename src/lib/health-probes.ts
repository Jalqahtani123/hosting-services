import "server-only";
import net from "node:net";
import { prisma } from "./prisma";
import { craftyConfigured, listCraftyServers } from "./crafty";
import { cloudflareConfigured } from "./dns";
import { stripeConfigured } from "./stripe";
import { offsiteConfig } from "./offsite";
import { sftpEnabled } from "./sftp-server";
import { reduceHealth, type Pill } from "./integration-health";

async function timed<T>(fn: () => Promise<T>, timeoutMs = 5000): Promise<{ ms: number; value?: T; error?: string }> {
  const t0 = performance.now();
  try {
    const value = await Promise.race([fn(), new Promise<never>((_, rej) => setTimeout(() => rej(new Error(`timed out after ${timeoutMs} ms`)), timeoutMs).unref?.())]);
    return { ms: performance.now() - t0, value };
  } catch (err) {
    return { ms: performance.now() - t0, error: err instanceof Error ? err.message : "failed" };
  }
}

function tcpListening(port: number, timeoutMs = 1000): Promise<boolean> {
  return new Promise((resolve) => {
    const sock = net.connect({ port, host: "127.0.0.1" });
    const done = (v: boolean) => {
      sock.destroy();
      resolve(v);
    };
    sock.setTimeout(timeoutMs, () => done(false));
    sock.once("connect", () => done(true));
    sock.once("error", () => done(false));
  });
}

/** Live integration health pills for /admin/operations. Every probe is bounded (≤ 3 s) and never throws. */
export async function collectHealthPills(opts: { discordConfigured: boolean }): Promise<(Pill & { key: string })[]> {
  const [db, crafty, cf, sftp] = await Promise.all([
    timed(() => prisma.$queryRaw`SELECT 1`),
    craftyConfigured() ? timed(() => listCraftyServers()) : Promise.resolve(null),
    cloudflareConfigured()
      ? timed(async () => {
          const res = await fetch(`${process.env.CLOUDFLARE_API_BASE || "https://api.cloudflare.com/client/v4"}/zones/${process.env.CLOUDFLARE_ZONE_ID}`, {
            headers: { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` },
            signal: AbortSignal.timeout(3000),
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
        })
      : Promise.resolve(null),
    sftpEnabled() ? tcpListening(Number(process.env.SFTP_PORT || 2022)) : Promise.resolve(false),
  ]);
  const craftyErr = crafty?.error ?? crafty?.value?.error;
  return [
    { key: "postgres", ...reduceHealth("PostgreSQL", { configured: true, required: true, reachable: !db.error, latencyMs: db.ms, error: db.error, slowMs: 500 }) },
    { key: "crafty", ...reduceHealth("Crafty API", { configured: craftyConfigured(), reachable: crafty ? !craftyErr : undefined, latencyMs: crafty?.ms, error: craftyErr, slowMs: 3000 }) },
    { key: "cloudflare", ...reduceHealth("Cloudflare", { configured: cloudflareConfigured(), reachable: cf ? !cf.error : undefined, latencyMs: cf?.ms, error: cf?.error, slowMs: 2500 }) },
    { key: "sftp", ...reduceHealth("SFTP", { configured: sftpEnabled(), reachable: sftpEnabled() ? sftp === true : undefined, error: sftp ? undefined : "nothing is listening on the SFTP port" }) },
    { key: "stripe", ...reduceHealth("Stripe", { configured: stripeConfigured() }) },
    { key: "discord", ...reduceHealth("Discord", { configured: opts.discordConfigured }) },
    { key: "s3", ...reduceHealth("S3 / R2", { configured: !!offsiteConfig() }) },
  ];
}
