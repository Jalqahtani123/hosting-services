import { translate, type Lang } from "./i18n-dict";

/** Modpack vs server compatibility, client-only filtering and install summary keys (pure, unit-tested). */

export type PackLoader = "fabric" | "forge" | "neoforge" | "quilt";

export type PackInfo = { loader: PackLoader | null; loaderVersion: string | null; mcVersion: string | null };

/** An install failure with a translatable message: `key` is an i18n-dict key, `vars` fill its placeholders. */
export class InstallError extends Error {
  constructor(readonly key: string, readonly vars: Record<string, string | number> = {}) {
    super(key);
    this.name = "InstallError";
  }
}

const LOADER_NAME: Readonly<Record<PackLoader, string>> = { fabric: "Fabric", forge: "Forge", neoforge: "NeoForge", quilt: "Quilt" };
export const packLoaderName = (l: PackLoader): string => LOADER_NAME[l];

/** The server software that can run a pack built for each loader (Quilt has no matching server software here). */
const SOFTWARE_FOR: Readonly<Record<PackLoader, string | null>> = { fabric: "FABRIC", forge: "FORGE", neoforge: "NEOFORGE", quilt: null };

/** Reads the loader out of a Modrinth `dependencies` map. */
export function loaderFromDependencies(deps: Record<string, string> | undefined): { loader: PackLoader | null; loaderVersion: string | null } {
  const d = deps ?? {};
  const keys: [string, PackLoader][] = [["fabric-loader", "fabric"], ["neoforge", "neoforge"], ["forge", "forge"], ["quilt-loader", "quilt"]];
  for (const [key, loader] of keys) if (typeof d[key] === "string") return { loader, loaderVersion: d[key] };
  return { loader: null, loaderVersion: null };
}

/** Reads the loader out of a CurseForge manifest.json (`minecraft.modLoaders[].id`, e.g. "forge-47.2.0"). */
export function loaderFromCurseManifest(json: unknown): PackInfo {
  const mc = (json as { minecraft?: { version?: unknown; modLoaders?: { id?: unknown; primary?: unknown }[] } } | null)?.minecraft;
  const mcVersion = typeof mc?.version === "string" ? mc.version : null;
  const list = (mc?.modLoaders ?? []).filter((m) => typeof m.id === "string") as { id: string; primary?: unknown }[];
  const pick = list.find((m) => m.primary === true) ?? list[0];
  const m = pick && /^(fabric|forge|neoforge|quilt)-(.+)$/i.exec(pick.id);
  return m ? { loader: m[1].toLowerCase() as PackLoader, loaderVersion: m[2], mcVersion } : { loader: null, loaderVersion: null, mcVersion };
}

const mm = (v: string): string | null => /^(\d+\.\d+)/.exec(v)?.[1] ?? null;

export type CompatResult = { warning: { key: string; vars: Record<string, string | number> } | null };

/**
 * Throws InstallError before anything is written when the pack cannot run on this server.
 * A different patch of the same Minecraft line (1.21 vs 1.21.4) only produces a warning.
 */
export function assertPackCompatible(pack: PackInfo, server: { software: string; version: string }): CompatResult {
  const mc = pack.mcVersion ?? "";
  if (pack.loader) {
    const needs = packLoaderName(pack.loader);
    const wanted = SOFTWARE_FOR[pack.loader];
    if (wanted === null) throw new InstallError("modpack.err.loaderUnavailable", { loader: needs, mc });
    if (server.software !== wanted) {
      const modded = ["FABRIC", "FORGE", "NEOFORGE"].includes(server.software);
      throw new InstallError(modded ? "modpack.err.wrongLoader" : "modpack.err.needsModded", { loader: needs, mc });
    }
  } else if (!["FABRIC", "FORGE", "NEOFORGE"].includes(server.software)) {
    throw new InstallError("modpack.err.needsModded", { loader: "Fabric, Forge or NeoForge", mc });
  }
  if (!pack.mcVersion) return { warning: null };
  const a = mm(pack.mcVersion);
  const b = mm(server.version);
  if (a && b && a !== b) throw new InstallError("modpack.err.wrongVersion", { loader: pack.loader ? packLoaderName(pack.loader) : "", mc, current: server.version });
  if (b && server.version !== pack.mcVersion) return { warning: { key: "modpack.warn.patch", vars: { mc, current: server.version } } };
  return { warning: null };
}

/** Folders in a CurseForge zip that only a game client uses. */
const CLIENT_ONLY_DIR = /^(?:resourcepacks|shaderpacks|screenshots)\//i;
export const isClientOnlyPath = (rel: string): boolean => CLIENT_ONLY_DIR.test(rel);

/** The success toast: a modpack summary (files added, client-only skipped, version note) or the plain add-on line, in the visitor's language. */
export function installMessage(
  lang: Lang,
  done: { file: string; exact: boolean; installed?: number; skipped?: number; warning?: CompatResult["warning"] },
): string {
  if (done.installed === undefined) return translate(lang, "addon.done", { file: done.file, note: done.exact ? "" : translate(lang, "addon.inexact") });
  let text = translate(lang, "modpack.done", { file: done.file, installed: done.installed });
  if (done.skipped) text += translate(lang, "modpack.skipped", { skipped: done.skipped });
  text += translate(lang, "modpack.restart");
  if (done.warning) text += " " + translate(lang, done.warning.key, done.warning.vars);
  if (!done.exact) text += translate(lang, "addon.inexact");
  return text;
}
