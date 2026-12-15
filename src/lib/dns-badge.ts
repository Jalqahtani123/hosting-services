/** Pure model for the server-header DNS pill (customer + staff wording). */
export type DnsBadgeTone = "live" | "error" | "neutral" | "syncing";

export type DnsBadgeModel = { tone: DnsBadgeTone; label: string; title?: string };

/**
 * ACTIVE -> "DNS Live"; ERROR -> the error (staff can re-sync); Cloudflare off / never synced -> a neutral note.
 * "pending" is only ever shown while a sync request is genuinely in flight (`syncing`).
 */
export function dnsBadgeModel(input: { status: string | null | undefined; error?: string | null; syncing?: boolean; isStaff: boolean }): DnsBadgeModel {
  if (input.syncing) return { tone: "syncing", label: "Syncing DNS…", title: "Updating the A + SRV records on Cloudflare" };
  if (input.status === "ACTIVE") return { tone: "live", label: "DNS Live", title: "A + SRV records are live on Cloudflare" };
  if (input.status === "ERROR") {
    const err = (input.error ?? "").trim();
    return input.isStaff
      ? { tone: "error", label: err ? `DNS error: ${err.slice(0, 80)}` : "DNS error", title: err || undefined }
      : { tone: "error", label: "DNS issue — use IP:port for now", title: "Staff have been notified; the numeric IP and port always work" };
  }
  return { tone: "neutral", label: "DNS automation off — players use IP:port", title: input.isStaff ? "Set CLOUDFLARE_API_TOKEN / CLOUDFLARE_ZONE_ID to automate subdomain records" : "Join with the numeric IP and port" };
}
