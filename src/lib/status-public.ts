/** Pure helpers for the public server status feed (unit-tested, no database or network). Never import server-only code here. */
import { SOFTWARE_INFO } from "./minecraft";
import { fqdn } from "./dns-payload";
import type { Software } from "@prisma/client";

export type PublicState = "online" | "offline" | "starting";

export type StatusRow = {
  name: string;
  software: Software;
  bedrockEnabled: boolean;
  version: string;
  status: string;
  subdomain: string | null;
  edition: "JAVA" | "BEDROCK";
  bedrockPort: number | null;
  maxPlayers: number | null;
  showOnStatus: boolean;
};

export type LiveState = { online: boolean; players: number; max: number; motd: string } | null;

export type PublicServer = {
  name: string;
  software: string;
  version: string;
  state: PublicState;
  players: number;
  maxPlayers: number;
  motd: string;
  address: string;
  bedrockPort: number | null;
};

export type StatusPayload = { servers: PublicServer[]; updatedAt: string };

/** Statuses that are never listed publicly. */
export const HIDDEN_STATUSES = ["TERMINATED", "ARCHIVED", "SUSPENDED"] as const;

export function isPubliclyListed(r: Pick<StatusRow, "showOnStatus" | "subdomain" | "status">): boolean {
  return r.showOnStatus === true && !!r.subdomain?.trim() && !(HIDDEN_STATUSES as readonly string[]).includes(r.status);
}

/** One printable line (strips control chars and Minecraft section-sign colour codes), capped at 120 characters. */
export function sanitizeMotd(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/§./g, "")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

export function publicState(status: string, live: LiveState): PublicState {
  if (status === "INSTALLING" || status === "STARTING") return "starting";
  if (status !== "RUNNING") return "offline";
  // Bedrock has no TCP status ping: a RUNNING Bedrock server has no live answer (null) and is reported online.
  if (live === null) return "online";
  return live.online ? "online" : "offline";
}

export function buildStatusPayload(rows: StatusRow[], liveFor: (r: StatusRow) => LiveState, domainSuffix: string, now = new Date()): StatusPayload {
  const servers: PublicServer[] = rows.filter(isPubliclyListed).map((r) => {
    const isBedrock = r.edition === "BEDROCK";
    const live = isBedrock ? null : liveFor(r);
    const state = publicState(r.status, live);
    return {
      name: r.name.slice(0, 60),
      software: r.bedrockEnabled ? "Paper + Geyser" : SOFTWARE_INFO[r.software]?.label ?? "Minecraft",
      version: r.version.slice(0, 24),
      state,
      players: state === "online" && live ? Math.max(0, live.players) : 0,
      maxPlayers: Math.max(0, live?.max || r.maxPlayers || 0),
      motd: state === "online" && live ? sanitizeMotd(live.motd) : "",
      address: fqdn(r.subdomain!.trim(), domainSuffix),
      bedrockPort: isBedrock || r.bedrockEnabled ? r.bedrockPort : null,
    };
  });
  servers.sort((a, b) => a.name.localeCompare(b.name));
  return { servers, updatedAt: now.toISOString() };
}

export type TtlCache<T> = { get: (load: () => Promise<T>) => Promise<T>; clear: () => void };

/** Single-flight TTL cache: concurrent callers share one load, results are reused until ttlMs has passed. The clock is injectable. */
export function createTtlCache<T>(ttlMs: number, now: () => number = Date.now): TtlCache<T> {
  let value: { v: T; at: number } | null = null;
  let inflight: Promise<T> | null = null;
  return {
    get(load) {
      if (value && now() - value.at < ttlMs) return Promise.resolve(value.v);
      if (inflight) return inflight;
      inflight = load()
        .then((v) => {
          value = { v, at: now() };
          return v;
        })
        .finally(() => {
          inflight = null;
        });
      return inflight;
    },
    clear() {
      value = null;
      inflight = null;
    },
  };
}
