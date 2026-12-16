/** Pure helpers for the customer dashboard server cards (unit-tested). */

type AddrSource = { subdomain: string | null; numericIp: string | null; port: number | null };

/** What the card shows as the join address, and whether it can be copied (masked or missing addresses never can). */
export function cardAddress(server: AddrSource, domainSuffix: string): { text: string; copyable: boolean } {
  if (server.subdomain) return { text: `${server.subdomain}.${domainSuffix}`.toLowerCase(), copyable: true };
  if (!server.numericIp) return { text: "-", copyable: false };
  const text = server.port && server.port !== 25565 ? `${server.numericIp}:${server.port}` : server.numericIp;
  return { text, copyable: !server.numericIp.includes("*") };
}

export type QuickState = { start: boolean; restart: boolean; console: boolean };

const BUSY = new Set(["STARTING", "STOPPING"]);
const GONE = new Set(["TERMINATED", "ARCHIVED"]);

/** Which quick buttons make sense for a status: Start only when the server is down, Restart only when it is up. */
export function quickActions(status: string, billingState: string, external = false): QuickState {
  if (external) return { start: false, restart: false, console: !GONE.has(status) && billingState !== "DELETED" };
  if (billingState === "DELETED" || GONE.has(status)) return { start: false, restart: false, console: false };
  if (status === "INSTALLING") return { start: false, restart: false, console: false };
  if (status === "SUSPENDED" || BUSY.has(status)) return { start: false, restart: false, console: true };
  return { start: status === "STOPPED" || status === "CRASHED", restart: status === "RUNNING", console: true };
}
