/** Resource pack settings in server.properties (pure, unit-tested). */
export type ResourcePackState = { url: string; sha1: string; required: boolean; prompt: string };

const PACK_KEYS = ["resource-pack", "resource-pack-sha1", "require-resource-pack", "resource-pack-prompt"] as const;
export const RESOURCE_PACK_MAX_BYTES = 250 * 1024 * 1024; // the Minecraft client's own limit
export const PROMPT_MAX = 120;
/** Where dropped resource packs are stored; the panel serves them publicly from /api/packs/<server>/<file>. */
export const PACK_DIR = "/resource-packs";

/** Prompt text is stored as a JSON text component; quotes, backslashes and line breaks are removed so it can never break the file. */
export function cleanPrompt(text: string): string {
  return text.replace(/[\r\n\t"\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, PROMPT_MAX);
}

export function promptToProperty(text: string): string {
  const t = cleanPrompt(text);
  return t ? JSON.stringify({ text: t }) : "";
}

export function promptFromProperty(value: string | undefined): string {
  if (!value) return "";
  try {
    const j = JSON.parse(value) as unknown;
    if (typeof j === "string") return cleanPrompt(j);
    if (j && typeof j === "object" && typeof (j as { text?: unknown }).text === "string") return cleanPrompt((j as { text: string }).text);
  } catch {
    /* plain text */
  }
  return cleanPrompt(value);
}

export function readResourcePack(props: Record<string, string>): ResourcePackState {
  return {
    url: (props["resource-pack"] ?? "").replace(/\\:/g, ":").trim(),
    sha1: (props["resource-pack-sha1"] ?? "").trim().toLowerCase(),
    required: props["require-resource-pack"] === "true",
    prompt: promptFromProperty(props["resource-pack-prompt"]),
  };
}

export function packProperties(p: ResourcePackState): Record<string, string> {
  return {
    "resource-pack": p.url,
    "resource-pack-sha1": p.sha1.toLowerCase(),
    "require-resource-pack": p.url && p.required ? "true" : "false",
    "resource-pack-prompt": p.url ? promptToProperty(p.prompt) : "",
  };
}

export const CLEARED_PACK: Record<string, string> = packProperties({ url: "", sha1: "", required: false, prompt: "" });
export { PACK_KEYS };

export type UrlCheck = { ok: true; url: string } | { ok: false; reason: string };

/** Static checks before we download anything: https only, no credentials, length that fits server.properties. */
export function checkPackUrl(input: string): UrlCheck {
  const raw = input.trim();
  if (!raw) return { ok: false, reason: "Paste the link to your resource pack (.zip)" };
  if (raw.length > 255) return { ok: false, reason: "That link is too long, Minecraft allows 255 characters. Use a shorter link." };
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return { ok: false, reason: "That doesn't look like a link" };
  }
  if (u.protocol !== "https:") return { ok: false, reason: "Use a link that starts with https://" };
  if (u.username || u.password) return { ok: false, reason: "Links with a password in them aren't allowed" };
  return { ok: true, url: u.toString() };
}

/** Friendly rewrite of share links that open a web page instead of the file (Dropbox, GitHub blob, Google Drive). */
export function directPackUrl(input: string): string {
  try {
    const u = new URL(input.trim());
    if (/(^|\.)dropbox\.com$/.test(u.hostname)) {
      u.searchParams.delete("dl");
      u.searchParams.set("dl", "1");
      return u.toString();
    }
    if (u.hostname === "github.com") {
      const m = /^\/([^/]+)\/([^/]+)\/blob\/(.+)$/.exec(u.pathname);
      if (m) return `https://github.com/${m[1]}/${m[2]}/raw/${m[3]}`;
    }
    const drive = /^\/file\/d\/([^/]+)/.exec(u.pathname);
    if (u.hostname === "drive.google.com" && drive) return `https://drive.google.com/uc?export=download&id=${drive[1]}`;
  } catch {
    /* leave as typed */
  }
  return input.trim();
}
