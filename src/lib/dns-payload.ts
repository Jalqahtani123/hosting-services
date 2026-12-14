/** Cloudflare DNS record bodies for a Minecraft subdomain (pure — unit-tested). */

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
