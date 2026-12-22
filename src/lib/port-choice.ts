/**
 * Customer-chosen port validation (pure, client-safe).
 *   Java (TCP):    strictly above 25599 and inside the customer pool (default 25600-25699).
 *   Bedrock (UDP): strictly above 19129 and inside the Bedrock pool (default 19160-19259).
 * Every Java port has a paired Bedrock port at the same offset (see ports.ts), so a Bedrock choice maps to one Java port.
 */
import { bedrockPortFor, type ClientPortPool } from "./ports";

export const JAVA_PORT_FLOOR = 25599;
export const BEDROCK_PORT_FLOOR = 19129;

export type PortEdition = "JAVA" | "BEDROCK";
export type PortCheck = { state: "available" | "in_use" | "out_of_range"; message: string; javaPort: number | null; bedrockPort: number | null };

/** What the server action returns: a normal check, or "sign in needed" for anonymous callers (never a redirect). */
export type PortCheckResult = PortCheck | { state: "auth_required"; message: string; javaPort: null; bedrockPort: null };

export function portRangeLabel(edition: PortEdition, pool: ClientPortPool): string {
  return edition === "JAVA" ? `${Math.max(pool.start, JAVA_PORT_FLOOR + 1)}-${pool.end}` : `${Math.max(pool.bedrockStart, BEDROCK_PORT_FLOOR + 1)}-${pool.bedrockEnd}`;
}

export function checkPortChoice(
  input: { edition: PortEdition; port: number },
  pool: ClientPortPool,
  used: { tcp: Iterable<number>; udp: Iterable<number> },
): PortCheck {
  const { edition, port } = input;
  const range = portRangeLabel(edition, pool);
  const out = (message: string): PortCheck => ({ state: "out_of_range", message, javaPort: null, bedrockPort: null });
  if (!Number.isInteger(port)) return out(`Enter a whole port number (${range})`);
  const javaPort = edition === "JAVA" ? port : pool.start + (port - pool.bedrockStart);
  const bedrockPort = edition === "BEDROCK" ? port : bedrockPortFor(port, pool.start, pool.bedrockStart);
  const floor = edition === "JAVA" ? JAVA_PORT_FLOOR : BEDROCK_PORT_FLOOR;
  const inPool = edition === "JAVA" ? port >= pool.start && port <= pool.end : port >= pool.bedrockStart && port <= pool.bedrockEnd;
  if (port <= floor || !inPool) return out(`Out of range, use ${range}${edition === "JAVA" ? " (TCP)" : " (UDP)"}`);
  const tcp = new Set(used.tcp);
  const udp = new Set(used.udp);
  if (tcp.has(javaPort) || udp.has(bedrockPort)) return { state: "in_use", message: "In use, pick another port", javaPort, bedrockPort };
  return { state: "available", message: "Available", javaPort, bedrockPort };
}

export type PortStatus = { state: "signin" | "available" | "in_use" | "out_of_range"; message?: string };
export const PORT_CHECK_FAILED = "Could not check the port, try again";

/**
 * Wizard status for the port field.
 * Anonymous: local range check only; in range shows the sign-in hint. Signed in: the server result, except that a
 * (swallowed) auth_required or failed call falls back to the local range check, then to the generic error, never the sign-in hint.
 */
export function portStatusFromServer(res: PortCheckResult | null, signedIn: boolean, input: { edition: PortEdition; port: number }, pool: ClientPortPool): PortStatus {
  if (signedIn && res && res.state !== "auth_required") return { state: res.state, message: res.message };
  const local = checkPortChoice(input, pool, { tcp: [], udp: [] });
  if (local.state === "out_of_range") return { state: "out_of_range", message: local.message };
  return signedIn ? { state: "out_of_range", message: PORT_CHECK_FAILED } : { state: "signin" };
}
