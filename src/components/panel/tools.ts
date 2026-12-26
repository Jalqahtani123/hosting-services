import type { ServerPerms } from "@/lib/access";
import type { CtrlServer } from "../server/types";
import { addonTabLabel } from "@/lib/addon-sources";
import { isProxy } from "@/lib/minecraft";

export const TOOL_IDS = [
  "console", "files", "proxy", "versions", "world", "properties", "motd", "players", "icon", "resourcepack", "plugins", "bedrock", "backups", "java", "resources", "profiler", "mctools",
  "schedules", "users", "activity", "billing",
] as const;
export type ToolId = (typeof TOOL_IDS)[number];

export type ToolDef = { id: ToolId; label: string; icon: string; group: "SERVER" | "MANAGEMENT"; keywords: string };

export const TOOLS: ToolDef[] = [
  { id: "console", label: "Console", icon: "Terminal", group: "SERVER", keywords: "logs commands terminal" },
  { id: "files", label: "Files", icon: "Folder", group: "SERVER", keywords: "file manager upload edit config" },
  { id: "proxy", label: "Proxy Setup", icon: "Network", group: "SERVER", keywords: "proxy velocity bungeecord forwarding secret backend servers network lobby" },
  { id: "versions", label: "Versions", icon: "GitBranch", group: "SERVER", keywords: "software paper fabric forge update minecraft version" },
  { id: "world", label: "World Manager", icon: "Map", group: "SERVER", keywords: "world map download upload reset seed" },
  { id: "properties", label: "Properties", icon: "SlidersHorizontal", group: "SERVER", keywords: "server.properties gamemode difficulty pvp whitelist cracked" },
  { id: "motd", label: "MOTD Studio", icon: "Palette", group: "SERVER", keywords: "motd colors message server list" },
  { id: "players", label: "Player Manager", icon: "Users", group: "SERVER", keywords: "players whitelist op ban kick" },
  { id: "icon", label: "Server Icon", icon: "ImageIcon", group: "SERVER", keywords: "icon picture logo" },
  { id: "resourcepack", label: "Resource Pack", icon: "Package", group: "SERVER", keywords: "resource pack texture pack textures download players join" },
  { id: "plugins", label: "Plugins", icon: "Puzzle", group: "SERVER", keywords: "plugins mods modpacks modrinth curseforge install jar" },
  { id: "bedrock", label: "Enable Bedrock / PE", icon: "Smartphone", group: "SERVER", keywords: "bedrock pocket edition mobile geyser floodgate console xbox" },
  { id: "backups", label: "Backups", icon: "Archive", group: "SERVER", keywords: "backup restore snapshot" },
  { id: "java", label: "Java Runtime", icon: "Coffee", group: "SERVER", keywords: "java runtime jvm flags aikar zgc" },
  { id: "resources", label: "Resources", icon: "Activity", group: "SERVER", keywords: "resources graphs cpu ram memory disk storage tps usage live history chart" },
  { id: "profiler", label: "Lag Profiler", icon: "Gauge", group: "SERVER", keywords: "lag tps profiler performance ram slow spark" },
  { id: "mctools", label: "Minecraft Tools", icon: "Calculator", group: "SERVER", keywords: "minecraft tools nether overworld coordinates calculator portal player lookup uuid skin smart restart countdown warn players" },
  { id: "schedules", label: "Schedules", icon: "CalendarClock", group: "MANAGEMENT", keywords: "schedule restart cron automatic tasks" },
  { id: "users", label: "Sub-users", icon: "UserPlus", group: "MANAGEMENT", keywords: "sub users co-owner staff invite permissions" },
  { id: "activity", label: "Activity", icon: "History", group: "MANAGEMENT", keywords: "activity log history audit who did" },
  { id: "billing", label: "Billing & Domain", icon: "CreditCard", group: "MANAGEMENT", keywords: "billing renew wallet domain subdomain rename custom address" },
];

/** The tool list with the add-ons tab named for what this server runs: Plugins, Mods & Modpacks or Plugins & Mods. */
export function toolsFor(software: string): ToolDef[] {
  const label = addonTabLabel(software);
  const proxy = isProxy(software);
  return TOOLS.filter((t) => (proxy ? !PROXY_HIDDEN_TOOLS.has(t.id) : t.id !== "proxy")).map((t) => (t.id === "plugins" ? { ...t, label } : t));
}

/** Tools that assume a playable world, server.properties, RCON players or a game loop: hidden (and locked) on proxies. */
const PROXY_HIDDEN_TOOLS: ReadonlySet<ToolId> = new Set<ToolId>(["world", "properties", "motd", "players", "icon", "resourcepack", "profiler", "mctools"]);

const ADDON_LABEL_KEY: Record<string, string> = { Plugins: "panel.tool.plugins", "Mods & Modpacks": "panel.tool.mods", "Plugins & Mods": "panel.tool.pluginsMods" };

/** Display name of a tool in the viewer's language (the add-ons tab keeps its software-specific wording). */
export function toolLabel(t: (key: string) => string, def: ToolDef): string {
  if (def.id === "plugins") return t(ADDON_LABEL_KEY[def.label] ?? "panel.tool.plugins");
  return t(`panel.tool.${def.id}`);
}

/** Shown when the server icon tool is locked: the icon is a file, so it follows the Files permission. */
export const ICON_LOCK_REASON = "Changing the server icon needs the Files permission, ask the server owner to grant it.";

/** Returns null when the tool is usable, or a plain-English reason why it's locked. */
export function toolLock(id: ToolId, server: CtrlServer, perms: ServerPerms): string | null {
  const hasFiles = server.provisioner === "MOCK" || server.provisioner === "DOCKER" || server.provisioner === "PTERODACTYL" || server.provisioner === "CRAFTY" || server.provisioner === "MANAGED";
  const external = server.provisioner === "EXTERNAL";
  const suspended = server.status === "SUSPENDED" && !perms.staff;
  const grace = server.billingState === "GRACE_PERIOD";
  const need: Record<ToolId, { perm: boolean; files: boolean; allowSuspended?: boolean }> = {
    console: { perm: perms.consoleView && !external, files: false },
    files: { perm: perms.files, files: true, allowSuspended: grace },
    world: { perm: perms.files, files: true, allowSuspended: grace },
    proxy: { perm: perms.properties, files: true },
    versions: { perm: perms.properties, files: true },
    resources: { perm: perms.consoleView && !external, files: false },
    profiler: { perm: perms.console && !external, files: false },
    // calculator and lookup are read-only; each card inside checks its own permission (console view for lookup, power for restart)
    mctools: { perm: (perms.consoleView || perms.power) && !external, files: false },
    activity: { perm: perms.owner || perms.staff || perms.subusers, files: false, allowSuspended: true },
    properties: { perm: perms.properties, files: true },
    motd: { perm: perms.properties, files: true },
    players: { perm: perms.players || perms.op, files: true },
    // uploading server-icon.png goes through the file API (and removing it through file delete), so it needs the Files permission, not Properties
    icon: { perm: perms.files, files: true },
    resourcepack: { perm: perms.properties, files: true },
    plugins: { perm: perms.files, files: true },
    bedrock: { perm: perms.properties, files: true },
    backups: { perm: perms.backups, files: true, allowSuspended: grace },
    java: { perm: perms.properties, files: true },
    schedules: { perm: perms.schedules && !external, files: false },
    users: { perm: perms.subusers, files: false, allowSuspended: true },
    billing: { perm: perms.billing || perms.settings, files: false, allowSuspended: true },
  };
  if (isProxy(server.software) && PROXY_HIDDEN_TOOLS.has(id)) return "A proxy only routes players to your backend servers, so this does not apply to it.";
  if (id === "proxy" && !isProxy(server.software)) return "Only for proxy servers.";
  if (id === "resourcepack" && server.edition === "BEDROCK") return "Resource packs from a link are for Java servers.";
  const n = need[id];
  if (!n.perm) return id === "icon" ? ICON_LOCK_REASON : "You don't have permission for this, ask the server owner.";
  if (n.files && !hasFiles) return "Not available for externally managed servers.";
  if (suspended && !n.allowSuspended) return grace ? "Locked while payment is overdue, renew to unlock." : "Unavailable while the server is suspended.";
  return null;
}
