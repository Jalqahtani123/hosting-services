import crypto from "node:crypto";

/** Offline-mode UUID, exactly as the server computes it ("OfflinePlayer:<name>", MD5, version 3). */
export function offlineUuid(name: string): string {
  const md5 = crypto.createHash("md5").update(`OfflinePlayer:${name}`).digest();
  md5[6] = (md5[6] & 0x0f) | 0x30;
  md5[8] = (md5[8] & 0x3f) | 0x80;
  const h = md5.toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

