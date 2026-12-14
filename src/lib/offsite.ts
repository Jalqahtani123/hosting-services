import "server-only";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { prisma } from "./prisma";
import { backupsRoot } from "./paths";
import { amzDate, encodeS3Path, signV4, UNSIGNED_PAYLOAD } from "./s3-sign";

/** Off-site sync of backups and World Backup Holds to S3 / Cloudflare R2. Off unless S3_* env vars are set. */
export function offsiteConfig() {
  const endpoint = process.env.S3_ENDPOINT?.replace(/\/+$/, "");
  const bucket = process.env.S3_BUCKET;
  const accessKeyId = process.env.S3_ACCESS_KEY_ID;
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY;
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) return null;
  return { endpoint, bucket, accessKeyId, secretAccessKey, region: process.env.S3_REGION || "auto", prefix: (process.env.S3_PREFIX ?? "mc-hosting/").replace(/^\/+/, "") };
}

export async function s3Request(method: "PUT" | "DELETE" | "HEAD", key: string, body?: { file: string; size: number }) {
  const c = offsiteConfig();
  if (!c) throw new Error("Off-site storage is not configured");
  const url = new URL(`${c.endpoint}/${c.bucket}/${encodeS3Path(key)}`);
  const headers: Record<string, string> = { "x-amz-date": amzDate(), "x-amz-content-sha256": UNSIGNED_PAYLOAD };
  if (body) headers["content-length"] = String(body.size);
  const { authorization } = signV4({ method, host: url.host, path: url.pathname, headers, payloadHash: UNSIGNED_PAYLOAD, region: c.region, accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey });
  const res = await fetch(url, {
    method,
    headers: { ...headers, authorization },
    body: body ? (Readable.toWeb(fs.createReadStream(body.file)) as ReadableStream) : undefined,
    // @ts-expect-error Node fetch needs duplex for streamed bodies
    duplex: body ? "half" : undefined,
    signal: AbortSignal.timeout(60 * 60_000),
  });
  if (!res.ok && !(method === "DELETE" && res.status === 404)) throw new Error(`S3 ${method} ${key} failed: HTTP ${res.status} ${(await res.text().catch(() => "")).slice(0, 200)}`);
  return res.status;
}

let running = false;
let lastRun = 0;

/** Uploads READY local backups and hold archives that are not off-site yet. Runs at most every 5 minutes. */
export async function syncOffsite(now = Date.now(), force = false): Promise<{ uploaded: number; failed: number } | null> {
  const c = offsiteConfig();
  if (!c || running || (!force && now - lastRun < 5 * 60_000)) return null;
  running = true;
  lastRun = now;
  let uploaded = 0;
  let failed = 0;
  try {
    const backups = await prisma.backup.findMany({ where: { status: "READY", offsiteKey: null, path: { not: null } }, orderBy: { createdAt: "asc" }, take: 20 });
    for (const b of backups) {
      try {
        const st = await fsp.stat(b.path!);
        const key = `${c.prefix}backups/${b.serverId}/${b.id}-${path.basename(b.path!)}`;
        await s3Request("PUT", key, { file: b.path!, size: st.size });
        await prisma.backup.update({ where: { id: b.id }, data: { offsiteKey: key, offsiteAt: new Date() } });
        uploaded++;
      } catch (err) {
        failed++;
        console.error("[offsite] backup upload failed", b.id, err instanceof Error ? err.message : err);
      }
    }
    const dir = path.join(backupsRoot(), "archives");
    const files = await fsp.readdir(dir).catch(() => [] as string[]);
    for (const f of files.filter((x) => x.endsWith(".tar.gz"))) {
      const marker = path.join(dir, `${f}.offsite`);
      if (fs.existsSync(marker)) continue;
      try {
        const st = await fsp.stat(path.join(dir, f));
        const key = `${c.prefix}archives/${f}`;
        await s3Request("PUT", key, { file: path.join(dir, f), size: st.size });
        await fsp.writeFile(marker, `${key}\n${new Date().toISOString()}\n`);
        uploaded++;
      } catch (err) {
        failed++;
        console.error("[offsite] archive upload failed", f, err instanceof Error ? err.message : err);
      }
    }
  } finally {
    running = false;
  }
  return { uploaded, failed };
}

/** Best-effort delete of the off-site copy when a backup is deleted. */
export async function deleteOffsite(key: string | null | undefined) {
  if (!key || !offsiteConfig()) return;
  await s3Request("DELETE", key).catch((err) => console.error("[offsite] delete failed", err instanceof Error ? err.message : err));
}
