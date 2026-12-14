import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { User } from "@prisma/client";
import { prisma } from "./prisma";
import { hashBackupCode, verifyTotp } from "./totp-core";

function key(): Buffer {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET is not set");
  return createHash("sha256").update(`totp:${secret}`).digest();
}

/** AES-256-GCM, stored as v1:<iv>:<tag>:<ciphertext> (base64). */
export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64"), c.getAuthTag().toString("base64"), enc.toString("base64")].join(":");
}

export function decryptSecret(stored: string): string {
  const [v, iv, tag, data] = stored.split(":");
  if (v !== "v1") throw new Error("Unknown secret format");
  const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
  d.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(data, "base64")), d.final()]).toString("utf8");
}

const lastCounter = new Map<string, number>();

/** Checks a 6-digit TOTP code (no replay within its window) or consumes a one-time backup code. */
export async function checkSecondFactor(user: Pick<User, "id" | "totpEnabled" | "totpSecret" | "totpBackupCodes">, code: string): Promise<"totp" | "backup" | null> {
  if (!user.totpEnabled || !user.totpSecret) return null;
  const raw = code.trim();
  if (/^\d{3}\s?\d{3}$/.test(raw)) {
    const counter = verifyTotp(decryptSecret(user.totpSecret), raw);
    if (counter === null || (lastCounter.get(user.id) ?? -1) >= counter) return null;
    lastCounter.set(user.id, counter);
    return "totp";
  }
  const hashes = Array.isArray(user.totpBackupCodes) ? (user.totpBackupCodes as string[]) : [];
  const h = hashBackupCode(raw);
  if (!hashes.includes(h)) return null;
  // Atomic consume: only succeeds if the stored list still contains it.
  const fresh = await prisma.user.findUnique({ where: { id: user.id }, select: { totpBackupCodes: true } });
  const list = Array.isArray(fresh?.totpBackupCodes) ? (fresh!.totpBackupCodes as string[]) : [];
  if (!list.includes(h)) return null;
  await prisma.user.update({ where: { id: user.id }, data: { totpBackupCodes: list.filter((x) => x !== h) } });
  return "backup";
}
