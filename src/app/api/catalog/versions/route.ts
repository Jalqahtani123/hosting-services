import { NextResponse } from "next/server";
import type { Software } from "@prisma/client";
import { getCatalog, getBuilds, getOfficialJava } from "@/lib/version-catalog";
import { SOFTWARE_INFO } from "@/lib/minecraft";
import { getSessionUser } from "@/lib/session";
import { allowHit } from "@/lib/rate-limit";
import { clientIp } from "@/lib/client-ip";

export const dynamic = "force-dynamic";

function parseSoftware(v: string | null): Software | null {
  return v && Object.prototype.hasOwnProperty.call(SOFTWARE_INFO, v) ? (v as Software) : null;
}

/** Public, customer-safe: version lists only (no upstream URLs). `?version=` adds that version's builds and Mojang's official Java. */
export async function GET(req: Request) {
  const ip = clientIp(req.headers) ?? "unknown";
  if (!allowHit(`catalog:get:${ip}`, 90, 60_000)) return NextResponse.json({ error: "Too many requests, try again in a minute." }, { status: 429 });
  const url = new URL(req.url);
  const software = parseSoftware(url.searchParams.get("software"));
  if (!software) return NextResponse.json({ error: "Unknown software" }, { status: 400 });
  const catalog = await getCatalog(software);
  const version = url.searchParams.get("version");
  const extra = version
    ? { builds: await getBuilds(software, version), officialJava: software === "VANILLA" || software === "PAPER" || software === "PURPUR" ? await getOfficialJava(version) : null }
    : {};
  return NextResponse.json({ ...catalog, ...extra });
}

/** "Refresh" button: forces an upstream fetch. Signed-in users only, rate limited per user (and cooled down per source). */
export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Sign in to refresh the version list." }, { status: 401 });
  if (!allowHit(`catalog:refresh:${user.id}`, 4, 60_000)) return NextResponse.json({ error: "Refreshing too often, try again in a minute." }, { status: 429 });
  const body = (await req.json().catch(() => null)) as { software?: string } | null;
  const software = parseSoftware(body?.software ?? null);
  if (!software) return NextResponse.json({ error: "Unknown software" }, { status: 400 });
  return NextResponse.json(await getCatalog(software, { force: true }));
}
