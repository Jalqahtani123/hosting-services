import fs from "node:fs/promises";
import path from "node:path";
import { archivedDirMatchesSlug } from "./server-slug";
import { TRIAL_EXPIRED_REASON } from "./trial";

/* ───────────── Pure path building / validation (unit-tested) ───────────── */

export const ARCHIVE_DIR_NAME = "_archived";

/** YYYY-MM-DD in UTC. */
export function archiveDateStamp(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** A single safe path segment: letters, digits, underscore, dot, dash; never "." / ".." / empty / starting with "_archived". */
export function isSafeSegment(name: string): boolean {
  if (!name || name === "." || name === ".." || name.length > 120) return false;
  if (name === ARCHIVE_DIR_NAME) return false;
  return /^[A-Za-z0-9_.-]+$/.test(name);
}

/** True when `target` is strictly inside `root` (lexical check on resolved paths; never equal to root). */
export function isInside(root: string, target: string): boolean {
  const r = path.resolve(root);
  const t = path.resolve(target);
  return t !== r && t.startsWith(r + path.sep);
}

export function assertInside(root: string, target: string, what = "path"): string {
  if (!isInside(root, target)) throw new Error(`Refusing to touch a ${what} outside ${path.basename(root)}`);
  return path.resolve(target);
}

/** `<folderName>_<YYYY-MM-DD>`, with `_2`, `_3`, … appended when that exact name already exists in the archive. */
export function archivedDirName(folderName: string, date: Date, existing: Iterable<string>): string {
  if (!isSafeSegment(folderName)) throw new Error("Unsafe folder name");
  const taken = new Set(existing);
  const base = `${folderName}_${archiveDateStamp(date)}`;
  if (!taken.has(base)) return base;
  for (let n = 2; n < 10_000; n++) if (!taken.has(`${base}_${n}`)) return `${base}_${n}`;
  throw new Error("Too many archives with the same name");
}

/** Where a live folder is parked: <serversRoot>/_archived/<archivedDirName>. */
export function archiveDestination(serversRootDir: string, folderName: string, date: Date, existing: Iterable<string>): { name: string; path: string } {
  const name = archivedDirName(folderName, date, existing);
  const archiveRootDir = path.join(serversRootDir, ARCHIVE_DIR_NAME);
  return { name, path: assertInside(archiveRootDir, path.join(archiveRootDir, name), "archive path") };
}

/** Validates a stored archivedPath: it must be a direct child of the archive root. */
export function archivedChild(archiveRootDir: string, archivedPath: string): string {
  const resolved = path.resolve(archivedPath);
  if (path.dirname(resolved) !== path.resolve(archiveRootDir) || !isSafeSegment(path.basename(resolved))) {
    throw new Error("The archived folder is not inside the archive directory");
  }
  return resolved;
}

/** Restore target: <serversRoot>/<folderName>, a direct child of the servers root. */
export function restoreTarget(serversRootDir: string, folderName: string): string {
  if (!isSafeSegment(folderName)) throw new Error("Unsafe folder name");
  return assertInside(serversRootDir, path.join(serversRootDir, folderName), "server folder");
}

/** Archive directory names that belong to a slug (customer_<slug>_<date>[_n]) — those names stay reserved. */
export function archivedNamesForSlug(entries: Iterable<string>, slug: string): string[] {
  return [...entries].filter((e) => archivedDirMatchesSlug(e, slug));
}

export const PAYMENT_OVERDUE_REASON = "Payment overdue, renew to bring the server back online";
export type RestoreBillingChoice = "KEEP" | "ACTIVE";
export type RestoreBillingPlan = { billingState: "ACTIVE" | "GRACE_PERIOD"; graceEndsAt: Date | null; suspend: boolean; suspendReason: string | null; warning: string | null };

/**
 * Billing state for a restored server. KEEP preserves the previous state; a term that already expired (or a server that was
 * in grace) goes to GRACE_PERIOD with a fresh grace window, suspended until the owner renews. ACTIVE restores it as paid-up.
 */
export function planRestoreBilling(
  server: { billingState: string; expiresAt: Date | null; graceEndsAt: Date | null; monthlyPrice: number; isTrial?: boolean; trialEndsAt?: Date | null },
  choice: RestoreBillingChoice,
  now: Date,
  graceDays: number,
): RestoreBillingPlan {
  // A trial never enters the paid grace flow: an expired one comes back as a trial suspended for expiry, so Keep Server & Renew still works.
  if (server.isTrial) {
    const ended = !!server.trialEndsAt && server.trialEndsAt.getTime() <= now.getTime();
    return {
      billingState: "ACTIVE",
      graceEndsAt: null,
      suspend: ended,
      suspendReason: ended ? TRIAL_EXPIRED_REASON : null,
      warning: ended ? "The free trial had already ended, so the server was restored suspended. The owner can press Keep Server & Renew to bring it back." : null,
    };
  }
  if (choice === "ACTIVE") return { billingState: "ACTIVE", graceEndsAt: null, suspend: false, suspendReason: null, warning: null };
  const expired = server.monthlyPrice > 0 && !!server.expiresAt && server.expiresAt.getTime() <= now.getTime();
  if (expired || server.billingState === "GRACE_PERIOD") {
    return {
      billingState: "GRACE_PERIOD",
      graceEndsAt: new Date(now.getTime() + graceDays * 86_400_000),
      suspend: true,
      suspendReason: PAYMENT_OVERDUE_REASON,
      warning: `The paid term had already ended, so the server was restored in a ${graceDays}-day grace period and stays suspended until the owner renews.`,
    };
  }
  return { billingState: "ACTIVE", graceEndsAt: null, suspend: false, suspendReason: null, warning: null };
}

/* ───────────── Thin filesystem wrappers ───────────── */

async function exists(p: string): Promise<boolean> {
  return fs.stat(p).then(() => true, () => false);
}

/** Names inside <serversRoot>/_archived (empty when it does not exist yet). */
export async function listArchivedDirs(serversRootDir: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(path.join(serversRootDir, ARCHIVE_DIR_NAME), { withFileTypes: true });
    return entries.filter((e) => e.isDirectory()).map((e) => e.name);
  } catch {
    return [];
  }
}

/** Moves a live server folder into the archive. Returns the new path, or null when the folder never existed. */
export async function moveFolderToArchive(serversRootDir: string, folderName: string, now = new Date()): Promise<string | null> {
  const source = restoreTarget(serversRootDir, folderName);
  if (!(await exists(source))) return null;
  const archiveRootDir = path.join(serversRootDir, ARCHIVE_DIR_NAME);
  await fs.mkdir(archiveRootDir, { recursive: true });
  const dest = archiveDestination(serversRootDir, folderName, now, await listArchivedDirs(serversRootDir));
  await fs.rename(source, dest.path);
  return dest.path;
}

/** Moves an archived folder back to <serversRoot>/<folderName>. Refuses when that directory already exists. */
export async function restoreFolderFromArchive(serversRootDir: string, archivedPath: string, folderName: string): Promise<string> {
  const from = archivedChild(path.join(serversRootDir, ARCHIVE_DIR_NAME), archivedPath);
  const to = restoreTarget(serversRootDir, folderName);
  if (!(await exists(from))) throw new Error("The archived folder is missing on disk");
  if (await exists(to)) throw new Error("A folder with the server's permanent name already exists, nothing was restored");
  await fs.rename(from, to);
  return to;
}

/** rm -rf of an archived folder, only after realpath checks prove it sits directly inside <serversRoot>/_archived. */
export async function purgeArchivedFolder(serversRootDir: string, archivedPath: string): Promise<boolean> {
  const archiveRootDir = path.join(serversRootDir, ARCHIVE_DIR_NAME);
  const candidate = archivedChild(archiveRootDir, archivedPath);
  if (!(await exists(candidate))) return false;
  const [realRoot, realTarget] = await Promise.all([fs.realpath(archiveRootDir), fs.realpath(candidate)]);
  assertInside(realRoot, realTarget, "archived folder");
  if (path.dirname(realTarget) !== realRoot) throw new Error("The archived folder resolves outside the archive directory");
  await fs.rm(realTarget, { recursive: true, force: true });
  return true;
}

/** Resolves a live server folder for download, refusing symlink escapes. */
export async function realServerFolder(serversRootDir: string, folderName: string): Promise<string | null> {
  const dir = restoreTarget(serversRootDir, folderName);
  if (!(await exists(dir))) return null;
  const [realRoot, realDir] = await Promise.all([fs.realpath(serversRootDir), fs.realpath(dir)]);
  assertInside(realRoot, realDir, "server folder");
  return realDir;
}

/** Same for an archived folder (download from the archive). */
export async function realArchivedFolder(serversRootDir: string, archivedPath: string): Promise<string | null> {
  const archiveRootDir = path.join(serversRootDir, ARCHIVE_DIR_NAME);
  const candidate = archivedChild(archiveRootDir, archivedPath);
  if (!(await exists(candidate))) return null;
  const [realRoot, realDir] = await Promise.all([fs.realpath(archiveRootDir), fs.realpath(candidate)]);
  assertInside(realRoot, realDir, "archived folder");
  return realDir;
}
