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

const INTERNAL_PATTERN = /crafty|:8443|docker|\/DATA\/AppData|_archived|driftpvp_customer_|\bcustomer_[a-z0-9_]+|\bmc-[a-z0-9]{20,}/i;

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
    .replace(/\bmc-[a-z0-9]{20,}\b/gi, "the server")
    .replace(/\bcustomer_[a-z0-9_]+(?:\/[\w.-]*)*/gi, "the server folder")
    .replace(/\bDocker( Engine| daemon| API)?\b/gi, "The game host")
    .replace(/Crafty( Controller)?( API)?/gi, "The game host")
    .replace(/\s{2,}/g, " ")
    .trim();
}
