import { logActivity } from "@/lib/activity";
import { NextResponse } from "next/server";
import { getProvisioner } from "@/lib/provisioner";
import { loadServer, sendCommand } from "@/lib/servers";
import { guard, errorJson } from "../guard";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(id, "consoleView");
  if ("error" in g) return g.error;
  const since = Number(new URL(req.url).searchParams.get("since") ?? 0) || 0;
  try {
    const server = await loadServer(id);
    const lines = await getProvisioner(server.provisioner).logs(server, since);
    return NextResponse.json({ lines });
  } catch (err) {
    return errorJson(err, 502);
  }
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(id, "console");
  if ("error" in g) return g.error;
  const body = (await req.json().catch(() => ({}))) as { command?: string };
  const command = String(body.command ?? "").trim();
  if (!command || command.length > 500 || /[\r\n]/.test(command)) return NextResponse.json({ error: "Invalid command" }, { status: 400 });
  try {
    await sendCommand(id, command);
    await logActivity(id, g.user.id, "console.command", command);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorJson(err, 502);
  }
}
