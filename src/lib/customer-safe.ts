/**
 * Customer isolation helpers (pure, unit-tested): customers must never learn that their server runs on Crafty
 * Controller — no craftyId, no CRAFTY_URL, no :8443, no "Crafty" wording.
 */

export const CRAFTY_INTERNAL_KEYS = ["craftyId", "craftyNodeId", "craftyServerId"] as const;

/** Backend label shown to a viewer: staff see the real kind, customers see CRAFTY as the neutral "MANAGED". */
export function viewerProvisioner(provisioner: string, staff: boolean): string {
  return !staff && provisioner === "CRAFTY" ? "MANAGED" : provisioner;
}

/** Removes Crafty-internal fields (recursively) from anything that is about to be sent to a customer. */
export function stripCraftyFields<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => stripCraftyFields(v)) as unknown as T;
  if (value && typeof value === "object" && !(value instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if ((CRAFTY_INTERNAL_KEYS as readonly string[]).includes(k)) continue;
      out[k] = stripCraftyFields(v);
    }
    return out as T;
  }
  return value;
}

/** Sanitizes server props for a viewer: staff get them untouched, customers get the stripped copy with a neutral backend. */
export function sanitizeServerForViewer<T extends { provisioner: string }>(server: T, staff: boolean): T {
  if (staff) return server;
  const clean = stripCraftyFields(server);
  return { ...clean, provisioner: viewerProvisioner(server.provisioner, false) };
}

/** Absolute host paths (tmp, home, var, srv, opt, root, mnt, data, app) — customer-visible paths such as /plugins/x.jar never match. */
const HOST_PATH_SRC = String.raw`(?:^|[\s'"(])\/(?:tmp|home|var|srv|opt|root|mnt|data|app|usr|etc|proc|run)(?:\/[\w.@+-]+)+`;

const INTERNAL_PATTERN = new RegExp(
  String.raw`crafty|:8443|docker|\/DATA\/AppData|_archived|driftpvp_customer_|\bcustomer_[a-z0-9_]+|\bmc-[a-z0-9]{20,}|` +
    HOST_PATH_SRC +
    String.raw`|^\s*Invalid \x60prisma\.|\b(?:ENOENT|EACCES|EPERM|ENOTDIR|EISDIR|ENOSPC|EMFILE|EEXIST)\b`,
  "i",
);

/** True when a message mentions backend names, folder paths or container names a customer must not see. */
export function isInternalMessage(message: string): boolean {
  return INTERNAL_PATTERN.test(message);
}

/** Turns a raw Crafty/network/Docker error into a message that is safe to show a customer (no hosts, ports, env names or product name). */
export function scrubInternalMessage(message: string): string {
  return message
    .replace(/\(set [^)]*\)/gi, "")
    .replace(/https?:\/\/[^\s)]+/gi, "the host")
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, "the host")
    .replace(/\b[\w.-]+:8443\b/g, "the host")
    .replace(/:8443\b/g, "")
    .replace(/CRAFTY_[A-Z_]+/g, "the host settings")
    // Folder / container / host-path details of the Docker backend
    .replace(/(?:\/[\w.-]+)*\/DATA\/AppData(?:\/[\w.-]+)*/g, "the host")
    .replace(/(?:\/[\w.-]+)*\/_archived(?:\/[\w.-]+)*/g, "the host")
    .replace(/\/(?:var\/run\/docker\.sock|app\/data(?:\/[\w.-]+)*)/g, "the host")
    .replace(/\bdriftpvp_customer_[\w-]*/gi, "the server")
    .replace(new RegExp(HOST_PATH_SRC, "g"), (m) => (/^[\s'"(]/.test(m) ? m[0] : "") + "the host")
    .replace(/\bmc-[a-z0-9]{20,}\b/gi, "the server")
    .replace(/\bcustomer_[a-z0-9_]+(?:\/[\w.-]*)*/gi, "the server folder")
    .replace(/\bDocker( Engine| daemon| API)?\b/gi, "The game host")
    .replace(/Crafty( Controller)?( API)?/gi, "The game host")
    .replace(/\s{2,}/g, " ")
    .trim();
}

const FS_MESSAGES: Record<string, string> = {
  ENOENT: "That file or folder was not found.",
  ENOTDIR: "That path is not a folder.",
  EISDIR: "That path is a folder, not a file.",
  EACCES: "The server could not access that file.",
  EPERM: "The server could not access that file.",
  ENOSPC: "The server is out of disk space.",
  EEXIST: "A file or folder with that name already exists.",
  EMFILE: "The host is busy, please try again.",
};

const PORT_ALLOCATION_PATTERN = /has no ports inside the customer pool|No free customer ports left/;
const NO_PORTS_MESSAGE = "No free ports are available right now, please try again later.";

/**
 * One customer-safe message for anything thrown: filesystem errors become plain sentences, database/ORM errors
 * (write conflicts, constraint failures) become "try again", and every message is scrubbed of backend names and host paths.
 */
export function customerErrorMessage(err: unknown, fallback = "Something went wrong"): string {
  if (!(err instanceof Error)) return fallback;
  // Port-allocation failures interpolate the internal node name; customers get a neutral sentence (the full text is logged by safe()).
  if (PORT_ALLOCATION_PATTERN.test(err.message)) return NO_PORTS_MESSAGE;
  const code = (err as { code?: unknown }).code;
  if (typeof code === "string" && FS_MESSAGES[code]) return FS_MESSAGES[code];
  if (/^PrismaClient/.test(err.name) || /^\s*Invalid \x60prisma\./.test(err.message)) {
    return code === "P2034" || /write conflict|deadlock/i.test(err.message) ? "That took too long to process, please try again." : "We couldn't save that, please try again.";
  }
  if (err.name === "ZodError") return "Please check what you entered and try again.";
  const fs = /\b(ENOENT|EACCES|EPERM|ENOTDIR|EISDIR|ENOSPC|EMFILE|EEXIST)\b/.exec(err.message);
  if (fs) return FS_MESSAGES[fs[1]];
  return isInternalMessage(err.message) || err.name === "CraftyError" ? scrubInternalMessage(err.message) : err.message;
}

/**
 * Label for the node a server runs on. Staff see the real node name; customers only ever get the flag and public
 * region (or the generic "Hosting node"), never Node.name, which is an internal inventory label.
 */
export function customerNodeLabel(
  node: { flag?: string | null; region?: string | null; name?: string | null },
  viewerIsStaff: boolean,
): string {
  const flag = node.flag?.trim() ?? "";
  const join = (text: string) => (flag ? `${flag} ${text}` : text);
  if (viewerIsStaff) {
    const name = node.name?.trim();
    if (name) return join(name);
  }
  const region = node.region?.trim();
  return region ? join(region) : "Hosting node";
}
