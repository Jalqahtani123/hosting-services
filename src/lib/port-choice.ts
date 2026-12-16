/**
 * Customer-chosen port validation (pure, client-safe).
 *   Java (TCP):    strictly above 25599 and inside the customer pool (default 25600-25699).
 *   Bedrock (UDP): strictly above 19129 and inside the Bedrock pool (default 19160-19259).
 * Every Java port has a paired Bedrock port at the same offset (see ports.ts), so a Bedrock choice maps to one Java port.
 */
import { bedrockPortFor, type PortPool } from "./ports";

export const JAVA_PORT_FLOOR = 25599;
export const BEDROCK_PORT_FLOOR = 19129;

export type PortEdition = "JAVA" | "BEDROCK";
export type PortCheck = { state: "available" | "in_use" | "out_of_range"; message: string; javaPort: number | null; bedrockPort: number | null };

export function portRangeLabel(edition: PortEdition, pool: PortPool): string {
  return edition === "JAVA" ? `${Math.max(pool.start, JAVA_PORT_FLOOR + 1)}-${pool.end}` : `${Math.max(pool.bedrockStart, BEDROCK_PORT_FLOOR + 1)}-${pool.bedrockEnd}`;
}

export function checkPortChoice(
  input: { edition: PortEdition; port: number },
  pool: PortPool,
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
