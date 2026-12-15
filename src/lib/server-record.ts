/** Pure rules for the Admin "Delete record" action on EXTERNAL / ghost servers (unit-tested). */

export type RecordLike = {
  status: string;
  billingState: string;
  provisioner: string;
  isExternal: boolean;
  craftyId: string | null;
};

export function isGhostOrExternal(s: RecordLike): boolean {
  return s.isExternal || s.provisioner === "EXTERNAL" || (s.provisioner === "CRAFTY" && !s.craftyId);
}

/**
 * Allowed for EXTERNAL / unlinked (Crafty provisioner without a crafty id) servers and for ones that are already
 * terminated. A live, Crafty- or Docker-linked customer server must go through the normal terminate flow.
 */
export function canDeleteServerRecord(s: RecordLike): { ok: true } | { ok: false; reason: string } {
  if (s.status === "TERMINATED" || s.status === "ARCHIVED" || s.billingState === "DELETED") return { ok: true };
  if (isGhostOrExternal(s)) return { ok: true };
  return { ok: false, reason: "This is a live customer server — use Terminate (it refunds nothing and releases the spot) before deleting its record." };
}
