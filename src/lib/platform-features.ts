/** The platform capabilities shown on the storefront. One entry per real, working feature; no placeholders, no repeats. */
export type PlatformFeature = { id: string; icon: "terminal" | "folder" | "globe" | "sliders" | "backup" | "users" | "puzzle"; title: string; description: string };

export const PLATFORM_FEATURES: readonly PlatformFeature[] = [
  { id: "console", icon: "terminal", title: "Live Console", description: "Watch logs in real time, filter errors and chat, and run commands from your browser." },
  { id: "files", icon: "folder", title: "File Manager", description: "Browse, edit and upload files in the panel, or connect with SFTP." },
  { id: "subdomain", icon: "globe", title: "Custom Subdomains", description: "Pick a short, memorable address for your server and share it with friends." },
  { id: "properties", icon: "sliders", title: "Properties Editor", description: "Change server.properties and Java settings with plain-language options." },
  { id: "backups", icon: "backup", title: "Automated Backups", description: "Scheduled backups you can restore or download in seconds." },
  { id: "access", icon: "users", title: "Multi-User Access", description: "Give staff or co-owners their own login with limited permissions." },
  { id: "addons", icon: "puzzle", title: "One-Click Plugin & Mod Installer", description: "Install server plugins and mods straight from Modrinth, no uploads needed." },
];
