import "server-only";
import { sendDiscordEmbed } from "./discord";
import { topupEmbed } from "./topup-request";

let warnedUnset = false;
/** Test hook: forget that the "unset" notice was already logged. */
export function resetTopupWebhookNotice() {
  warnedUnset = false;
}

export type TopupWebhookResult = "sent" | "skipped" | "failed";

/**
 * Posts the new-request embed to DISCORD_TOPUP_WEBHOOK_URL. Never throws: a missing URL is skipped (logged once per
 * process) and any network / Discord failure is only logged, so a webhook problem can never break the customer's request.
 */
export async function notifyTopupRequest(embed: Parameters<typeof topupEmbed>[0], username: string): Promise<TopupWebhookResult> {
  try {
    const url = process.env.DISCORD_TOPUP_WEBHOOK_URL?.trim();
    if (!url) {
      if (!warnedUnset) {
        warnedUnset = true;
        console.warn("[topup] DISCORD_TOPUP_WEBHOOK_URL is not set: new top-up requests are not announced on Discord");
      }
      return "skipped";
    }
    const e = topupEmbed(embed);
    const ok = await sendDiscordEmbed(url, username, { title: e.title, description: e.description, fields: e.fields, color: e.color });
    if (!ok) console.error("[topup] Discord webhook rejected the top-up notification");
    return ok ? "sent" : "failed";
  } catch (err) {
    console.error("[topup] Discord webhook failed", err);
    return "failed";
  }
}
