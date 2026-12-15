/**
 * Joinability checklist model (pure — unit-tested). The server action gathers raw probe results
 * (TCP connect, Server List Ping, DNS lookups) and this module turns them into the customer-facing checklist.
 */

export type CheckState = "pass" | "warn" | "fail" | "skip";
export type CheckId = "tcp" | "dns" | "motd" | "players" | "version";
export type CheckItem = { id: CheckId; label: string; state: CheckState; detail: string };
export type Overall = "ok" | "partial" | "down";

export type JoinabilityRaw = {
  edition: "JAVA" | "BEDROCK";
  /** Connect address stored for the server; null when the server has no ip/port yet. */
  ip: string | null;
  port: number | null;
  tcp: { ok: boolean; latencyMs: number | null } | null;
  slp: { online: number; max: number; version: string; description: string } | null;
  dns: {
    fqdn: string | null;
    /** A-record answers, or null when the lookup failed / timed out. */
    aRecords: string[] | null;
    /** SRV answers, or null when the lookup failed / timed out. */
    srv: { port: number; name: string }[] | null;
  };
};

export type JoinabilityResult = { overall: Overall; headline: string; items: CheckItem[]; checkedAt: string };

const trimDot = (s: string) => s.replace(/\.$/, "").toLowerCase();

/** One-line, printable MOTD (collapses whitespace/newlines, strips control chars, caps length). */
export function cleanMotd(raw: string): string {
  // eslint-disable-next-line no-control-regex
  return raw.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
}

export function dnsCheck(raw: JoinabilityRaw["dns"], ip: string | null, port: number | null, showAddress: boolean): CheckItem {
  const label = "Domain name";
  if (!raw.fqdn) return { id: "dns", label, state: "skip", detail: "no subdomain" };
  if (raw.aRecords === null) return { id: "dns", label, state: "fail", detail: `${raw.fqdn} did not resolve yet — new names can take a minute` };
  if (!raw.aRecords.length) return { id: "dns", label, state: "fail", detail: `${raw.fqdn} has no A record yet` };
  const aOk = !!ip && raw.aRecords.includes(ip);
  const srvOk = !!raw.srv && raw.srv.some((r) => (port === null || r.port === port) && trimDot(r.name) === trimDot(raw.fqdn!));
  const srvAny = !!raw.srv && raw.srv.length > 0;
  if (aOk && srvOk) return { id: "dns", label, state: "pass", detail: `${raw.fqdn} points to the server (A + SRV)` };
  if (aOk && !srvAny) return { id: "dns", label, state: "warn", detail: `${raw.fqdn} points to the server, but the SRV record is missing — players must type the port` };
  if (aOk) return { id: "dns", label, state: "warn", detail: `${raw.fqdn} points to the server, but the SRV record has a different port or target` };
  const got = showAddress ? ` (it points to ${raw.aRecords.slice(0, 2).join(", ")})` : "";
  return { id: "dns", label, state: "fail", detail: `${raw.fqdn} points to a different address than the server${got}` };
}

export function buildJoinability(raw: JoinabilityRaw, opts: { showAddress: boolean; now?: Date }): JoinabilityResult {
  const items: CheckItem[] = [];
  const where = raw.ip && raw.port !== null ? (opts.showAddress ? `${raw.ip}:${raw.port}` : "the server address") : null;
  const bedrock = raw.edition === "BEDROCK";

  if (!where) {
    items.push({ id: "tcp", label: "Server reachable", state: "fail", detail: "The server has no address yet — it appears once the install finishes" });
  } else if (bedrock) {
    items.push({ id: "tcp", label: "Server reachable", state: "skip", detail: "Bedrock uses UDP, which can't be tested from here" });
  } else if (raw.tcp?.ok) {
    const ms = raw.tcp.latencyMs;
    const slow = ms !== null && ms > 400;
    items.push({ id: "tcp", label: "Server reachable", state: slow ? "warn" : "pass", detail: `Connected to ${where}${ms !== null ? ` in ${ms} ms` : ""}${slow ? " (slow)" : ""}` });
  } else {
    items.push({ id: "tcp", label: "Server reachable", state: "fail", detail: `Could not connect to ${where} — start the server and check the port is forwarded` });
  }

  items.push(dnsCheck(raw.dns, raw.ip, raw.port, opts.showAddress));

  const skipSlp = bedrock || !where;
  const slpDetail = (up: string) => (raw.tcp?.ok ? "Connected, but the server did not answer the status request yet (still starting?)" : up);
  if (skipSlp) {
    for (const [id, label] of [["motd", "Server list message"], ["players", "Players"], ["version", "Version"]] as const) items.push({ id, label, state: "skip", detail: bedrock ? "Not available for Bedrock" : "Waiting for an address" });
  } else if (!raw.slp) {
    const d = slpDetail("Server is offline or unreachable");
    items.push({ id: "motd", label: "Server list message", state: "fail", detail: d }, { id: "players", label: "Players", state: "fail", detail: d }, { id: "version", label: "Version", state: "fail", detail: d });
  } else {
    const motd = cleanMotd(raw.slp.description);
    items.push({ id: "motd", label: "Server list message", state: motd ? "pass" : "warn", detail: motd || "Empty MOTD — set one in MOTD Studio" });
    const { online, max } = raw.slp;
    items.push({ id: "players", label: "Players", state: max > 0 && online >= max ? "warn" : "pass", detail: max > 0 ? `${online} / ${max} online${online >= max ? " — server is full" : ""}` : `${online} online` });
    const v = raw.slp.version.replace(/[^\x20-\x7e]/g, "").trim().slice(0, 40);
    items.push({ id: "version", label: "Version", state: v ? "pass" : "warn", detail: v || "Unknown" });
  }

  const considered = items.filter((i) => i.state !== "skip");
  const tcp = items[0];
  const hardDown = tcp.state === "fail" || (!bedrock && !raw.slp && !!where);
  const anyProblem = considered.some((i) => i.state === "fail" || i.state === "warn");
  const overall: Overall = hardDown ? "down" : anyProblem ? "partial" : "ok";
  const headline =
    overall === "ok" ? "Players can join right now" : overall === "partial" ? "Players can probably join — a few things need attention" : "Players can't join yet";
  return { overall, headline, items, checkedAt: (opts.now ?? new Date()).toISOString() };
}

/** Per-server cooldown: ms still to wait before another probe is allowed (0 = go ahead). */
export function probeCooldownMs(lastAt: number | undefined, now: number, windowMs = 5_000): number {
  if (lastAt === undefined) return 0;
  return Math.max(0, lastAt + windowMs - now);
}
