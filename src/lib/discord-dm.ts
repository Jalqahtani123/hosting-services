/** Best-effort Discord direct messages through the bot REST API. Never throws. */

/** DISCORD_API_BASE overrides the endpoint (test harness only). */
function api(): string {
  return process.env.DISCORD_API_BASE || "https://discord.com/api/v10";
}
const TIMEOUT_MS = 6000;
/** Discord caps a message at 2000 characters. */
export const DISCORD_MAX_CONTENT = 2000;

export function discordDmConfigured(): boolean {
  return !!process.env.DISCORD_BOT_TOKEN;
}

/** Pure request bodies for the two REST calls (unit-tested). */
export function buildDiscordDmPayloads(recipientId: string, text: string): { channel: { recipient_id: string }; message: { content: string } } {
  return { channel: { recipient_id: recipientId }, message: { content: text.slice(0, DISCORD_MAX_CONTENT) } };
}

export type DiscordDmResult = { attempted: boolean; delivered: boolean; error?: string };

async function call(path: string, body: unknown, token: string): Promise<{ status: number; json: { id?: string } }> {
  const res = await fetch(`${api()}${path}`, {
    method: "POST",
    headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const json = (await res.json().catch(() => ({}))) as { id?: string };
  return { status: res.status, json };
}

/** POST /users/@me/channels then POST /channels/{id}/messages. Errors are logged and swallowed. */
export async function sendDiscordDm(discordUserId: string, text: string): Promise<DiscordDmResult> {
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token || !discordUserId) return { attempted: false, delivered: false, error: "Discord bot is not configured" };
  const payloads = buildDiscordDmPayloads(discordUserId, text);
  try {
    const ch = await call("/users/@me/channels", payloads.channel, token);
    if (ch.status >= 300 || !ch.json.id) throw new Error(`could not open a DM channel (HTTP ${ch.status})`);
    const msg = await call(`/channels/${ch.json.id}/messages`, payloads.message, token);
    if (msg.status >= 300) throw new Error(`message rejected (HTTP ${msg.status})`);
    return { attempted: true, delivered: true };
  } catch (err) {
    const error = err instanceof Error ? err.message : "failed";
    console.error("[discord-dm] failed", error);
    return { attempted: true, delivered: false, error };
  }
}
