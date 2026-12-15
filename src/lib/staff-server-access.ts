/**
 * Per-staff server scoping (pure — shared by server enforcement, the admin UI and unit tests).
 *
 *  - ADMIN always sees every server.
 *  - STAFF see: NONE → nothing, SELECTED → only `allowedServerIds`, ALL → every server.
 *  - Everyone else (customers) is not covered by this helper: it returns "no staff access".
 *
 * An unassigned server must look like it does not exist to staff ("not found", never "forbidden"), so every
 * server-side entry point uses canStaffAccessServer / staffServerFilter instead of its own check.
 */

export const SERVER_ACCESS_MODES = ["NONE", "SELECTED", "ALL"] as const;
export type ServerAccessMode = (typeof SERVER_ACCESS_MODES)[number];

export const SERVER_ACCESS_LABELS: Record<ServerAccessMode, { label: string; help: string }> = {
  NONE: { label: "None", help: "No servers are visible to this staff member." },
  SELECTED: { label: "Selected", help: "Only the servers ticked below." },
  ALL: { label: "All servers", help: "Every customer and network server." },
};

export type StaffServerAccess = { serverAccessMode: ServerAccessMode; allowedServerIds: string[] };

export type ServerScopeUser = {
  role: string;
  isActive?: boolean;
  serverAccessMode?: string | null;
  allowedServerIds?: string[] | null;
};

export function isServerAccessMode(v: unknown): v is ServerAccessMode {
  return typeof v === "string" && (SERVER_ACCESS_MODES as readonly string[]).includes(v);
}

/** Unknown / missing → the safe default (NONE); ids are de-duplicated, trimmed strings only. */
export function normalizeServerAccess(raw: { serverAccessMode?: unknown; allowedServerIds?: unknown } | null | undefined): StaffServerAccess {
  const mode = isServerAccessMode(raw?.serverAccessMode) ? raw.serverAccessMode : "NONE";
  const ids = Array.isArray(raw?.allowedServerIds)
    ? [...new Set(raw.allowedServerIds.filter((x): x is string => typeof x === "string").map((x) => x.trim()).filter(Boolean))]
    : [];
  return { serverAccessMode: mode, allowedServerIds: mode === "SELECTED" ? ids : [] };
}

/** Prisma `where` fragment for the Server model that limits a query to what the user may reach. */
export type StaffServerWhere = Record<string, never> | { id: { in: string[] } };

/** `{}` = unrestricted; `{ id: { in: [...] } }` = limited (an empty list matches nothing). */
export function staffServerFilter(user: ServerScopeUser | null | undefined): StaffServerWhere {
  if (!user || user.isActive === false) return { id: { in: [] } };
  if (user.role === "ADMIN") return {};
  if (user.role !== "STAFF") return { id: { in: [] } };
  const a = normalizeServerAccess(user);
  if (a.serverAccessMode === "ALL") return {};
  if (a.serverAccessMode === "SELECTED") return { id: { in: a.allowedServerIds } };
  return { id: { in: [] } };
}

export function canStaffAccessServer(user: ServerScopeUser | null | undefined, serverId: string): boolean {
  const f = staffServerFilter(user);
  if (!("id" in f)) return true;
  return f.id.in.includes(serverId);
}

/** True when the user sees every server (ADMIN or STAFF with ALL). */
export function hasAllServers(user: ServerScopeUser | null | undefined): boolean {
  return !("id" in staffServerFilter(user));
}

/** Validates a requested mode + ids; `existingIds` are the ids that really exist (SELECTED needs every id to exist). */
export function validateServerAccessInput(
  raw: { serverAccessMode?: unknown; allowedServerIds?: unknown },
  existingIds: ReadonlySet<string> | null,
): { ok: true; value: StaffServerAccess } | { ok: false; error: string } {
  if (raw.serverAccessMode !== undefined && !isServerAccessMode(raw.serverAccessMode)) return { ok: false, error: "Server access must be None, Selected or All" };
  if (raw.allowedServerIds !== undefined && (!Array.isArray(raw.allowedServerIds) || raw.allowedServerIds.some((x) => typeof x !== "string"))) {
    return { ok: false, error: "Allowed servers must be a list of server ids" };
  }
  const value = normalizeServerAccess(raw);
  if (value.allowedServerIds.length > 2000) return { ok: false, error: "Too many servers selected" };
  if (value.serverAccessMode === "SELECTED" && existingIds) {
    const missing = value.allowedServerIds.filter((id) => !existingIds.has(id));
    if (missing.length) return { ok: false, error: `${missing.length} selected server${missing.length === 1 ? "" : "s"} no longer exist` };
  }
  return { ok: true, value };
}
