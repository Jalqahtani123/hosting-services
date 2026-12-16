import { defaultPort } from "./minecraft";
import { parseProperties, updateProperties, capMaxPlayers } from "./properties";

type PortServer = { software: Parameters<typeof defaultPort>[0]; provisioner: string; port: number | null };
type GuardedServer = PortServer & { maxPlayers?: number | null };

/**
 * The port keys customers can't change in server.properties. Docker containers always listen on the image's own port
 * inside the container and the panel publishes the database-assigned host port to it, so the in-file value is the
 * container port. Other backends (Crafty, Pterodactyl) listen on the assigned port directly.
 */
export function lockedPortProperties(server: PortServer): Record<string, string> {
  if (server.software === "BEDROCK") return { "server-port": "19132", "server-portv4": "19132", "server-portv6": "19133" };
  // server-ip must stay blank so the server binds every interface (a stale value makes it unreachable from outside the container).
  return { "server-ip": "", "server-port": String(server.provisioner === "DOCKER" ? defaultPort(server.software) : server.port ?? 25565) };
}

/** Rewrites only the locked keys; everything else (comments, order, the customer's other settings) is kept. */
export function applyPortLock(text: string, server: PortServer): string {
  const locked = lockedPortProperties(server);
  const current = parseProperties(text);
  // Bedrock files that never had the v4 / v6 keys get them added; Java files only ever get server-port.
  if (Object.entries(locked).every(([k, v]) => current[k] === v)) return text;
  return updateProperties(text, locked);
}

/** True for the server's root server.properties however the path was typed ("/server.properties", "server.properties", "./a/../server.properties"). */
export function isServerPropertiesPath(file: string): boolean {
  const parts: string[] = [];
  for (const seg of file.replace(/\\/g, "/").split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return parts.length === 1 && parts[0].toLowerCase() === "server.properties";
}

/**
 * Everything a server.properties write must respect, whichever way it arrives (editor, file manager, upload):
 * the assigned port is put back and max-players can never exceed what the server was sold with.
 */
export function guardServerProperties(text: string, server: GuardedServer): string {
  const locked = applyPortLock(text, server);
  const current = parseProperties(locked)["max-players"];
  if (current === undefined) return locked;
  const capped = capMaxPlayers({ "max-players": current }, server.maxPlayers)["max-players"];
  return capped === current ? locked : updateProperties(locked, { "max-players": capped });
}
