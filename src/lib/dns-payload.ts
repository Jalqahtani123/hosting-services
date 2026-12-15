/** Cloudflare DNS record bodies for a Minecraft subdomain (pure — unit-tested). */

/** Cap on how long a request waits for Cloudflare before answering (the sync keeps running in the background). */
export const DNS_SYNC_TIMEOUT_MS = 6000;

export function fqdn(subdomain: string, domain: string) {
  return `${subdomain}.${domain}`.toLowerCase();
}

export function aRecord(subdomain: string, domain: string, ip: string) {
  return { type: "A", name: fqdn(subdomain, domain), content: ip, ttl: 60, proxied: false, comment: "mc-hosting: game server" };
}

/** _minecraft._tcp.<sub>.<domain> → <sub>.<domain>:<port> so players can join without typing the port. */
export function srvRecord(subdomain: string, domain: string, port: number) {
  return {
    type: "SRV",
    name: `_minecraft._tcp.${fqdn(subdomain, domain)}`,
    ttl: 60,
    data: { priority: 0, weight: 5, port, target: fqdn(subdomain, domain) },
    comment: "mc-hosting: game server",
  };
}

/** Toast text after a DNS sync caused by a port / subdomain change (pure). */
export function dnsToast(status: string, subject: "Port" | "Subdomain", error?: string): string {
  if (status === "ACTIVE") return "VPS IP & Cloudflare DNS synced";
  if (status === "ERROR") return `${subject} changed, but DNS update failed: ${error ?? "unknown error"}`;
  return `${subject} changed — DNS automation is off`;
}
