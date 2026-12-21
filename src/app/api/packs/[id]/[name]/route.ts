import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { fileStore } from "@/lib/files";
import { PACK_DIR, RESOURCE_PACK_MAX_BYTES } from "@/lib/resource-pack";
import { safeFileName } from "@/lib/addon-sources";
import { allowHit } from "@/lib/rate-limit";
import { clientIp } from "@/lib/client-ip";

export const dynamic = "force-dynamic";

/** The file store reads whole files into memory, so downloads are limited per visitor and per server instead of streamed. */
const PER_IP_LIMIT = 20;
const PER_SERVER_LIMIT = 120;
const WINDOW_MS = 60_000;

/** Public download of a resource pack the owner dropped into the panel (players' game clients fetch it, so no login). Only .zip files in /resource-packs. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string; name: string }> }) {
  const { id, name: raw } = await params;
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const name = safeFileName(decoded, [".zip"]);
  if (!name) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const server = await prisma.server.findUnique({ where: { id } });
  if (!server || ["SUSPENDED", "TERMINATED", "ARCHIVED"].includes(server.status) || server.billingState !== "ACTIVE") return NextResponse.json({ error: "Not found" }, { status: 404 });
  // Counted only for servers that exist, so junk ids can't fill the limiter. The per-visitor key uses only Cloudflare's header
  // (X-Forwarded-For is client-controlled). Without a trusted IP header (no cf-connecting-ip) only the shared per-server cap
  // applies. The per-visitor key is checked first, so one visitor's rejected requests never burn the shared per-server budget.
  const ip = clientIp({ get: (n) => (n === "cf-connecting-ip" ? req.headers.get(n) : null) });
  const tooMany = () => NextResponse.json({ error: "Too many downloads, try again in a minute" }, { status: 429, headers: { "Retry-After": "60" } });
  if (ip && !allowHit(`pack:${id}:${ip}`, PER_IP_LIMIT, WINDOW_MS)) return tooMany();
  if (!allowHit(`pack:${id}`, PER_SERVER_LIMIT, WINDOW_MS)) return tooMany();
  const store = fileStore(server);
  const listed = await store.list(PACK_DIR).catch(() => null);
  const entry = listed?.find((f) => !f.isDir && f.name === name);
  if (!entry || entry.size > RESOURCE_PACK_MAX_BYTES) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const data = await store.readBinary(`${PACK_DIR}/${name}`).catch(() => null);
  if (!data || data.length > RESOURCE_PACK_MAX_BYTES) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return new NextResponse(new Uint8Array(data), {
    headers: { "Content-Type": "application/zip", "Content-Length": String(data.length), "Cache-Control": "public, max-age=60", "Content-Disposition": `attachment; filename="${encodeURIComponent(name)}"` },
  });
}
