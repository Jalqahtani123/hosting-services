import "server-only";
import { prisma } from "./prisma";

export type DiscordEvent = "signup" | "topup" | "order" | "ticket" | "billing";

const COLORS: Record<DiscordEvent, number> = {
  signup: 0x6366f1,
  topup: 0xf59e0b,
  order: 0x22c55e,
  ticket: 0x0ea5e9,
  billing: 0xef4444,
};

export type EmbedField = { name: string; value: string; inline?: boolean };

/** Fire-and-forget rich embed to the webhook configured for this event type. */
export async function notifyDiscord(event: DiscordEvent, title: string, description: string, fields: EmbedField[] = []) {
  try {
    const s = await prisma.siteSettings.findUnique({ where: { id: "default" } });
    if (!s) return;
    const url = {
      signup: s.webhookSignups,
      topup: s.webhookTopups,
      order: s.webhookOrders,
      ticket: s.webhookTickets,
      // billing alerts fall back to the tickets channel so they are never silently dropped
      billing: s.webhookBilling ?? s.webhookTickets,
    }[event];
    if (!url) return;
    await sendDiscordEmbed(url, s.brandName, { title, description, fields, color: COLORS[event] });
  } catch (err) {
    console.error("[discord] webhook failed", err);
  }
}

export async function sendDiscordEmbed(
  url: string,
  username: string,
  embed: { title: string; description: string; fields?: EmbedField[]; color?: number },
): Promise<boolean> {
  if (!/^https:\/\/(?:\w+\.)?discord(?:app)?\.com\/api\/webhooks\//.test(url)) return false;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 5000);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: ctrl.signal,
      body: JSON.stringify({
        username,
        embeds: [
          {
            title: embed.title.slice(0, 256),
            description: embed.description.slice(0, 4000),
            color: embed.color ?? 0x22c55e,
            fields: (embed.fields ?? []).slice(0, 25).map((f) => ({ ...f, value: f.value.slice(0, 1024) || "-" })),
            timestamp: new Date().toISOString(),
          },
        ],
      }),
    });
    return res.ok;
  } finally {
    clearTimeout(t);
  }
}
