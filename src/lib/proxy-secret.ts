import "server-only";
import crypto from "node:crypto";

/** Random Velocity modern-forwarding secret (24 url-safe chars). Server-only: never import from a client component. */
export function generateForwardingSecret(): string {
  return crypto.randomBytes(18).toString("base64url");
}
