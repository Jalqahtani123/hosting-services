/**
 * Pure helpers for the live "how much can I still add" line on the top-up card. Amounts are integer minor units.
 * Same formula as `onlineAmountError` in gateways.ts (cap - balance, clamped at 0).
 */

/** Room left under the wallet cap. null = no cap (unlimited). Non-finite input is treated as "no usable number". */
export function walletHeadroom(balanceMinor: number, capMinor: number | null | undefined): number | null {
  if (capMinor === null || capMinor === undefined || !Number.isFinite(capMinor)) return null;
  const balance = Number.isFinite(balanceMinor) ? Math.trunc(balanceMinor) : 0;
  return Math.max(0, Math.trunc(capMinor) - balance);
}

export type HeadroomState = "ok" | "over" | "full";

/** 'full' when nothing fits, 'over' when the typed amount exceeds the room, else 'ok'. */
export function headroomState(headroom: number, amountMinor: number | null | undefined): HeadroomState {
  if (headroom === 0) return "full";
  if (typeof amountMinor === "number" && Number.isFinite(amountMinor) && amountMinor > headroom) return "over";
  return "ok";
}

/** Typed major-unit string ("12.5") to minor units; null when empty, not a positive number or not finite. */
export function amountInputToMinor(input: string): number | null {
  if (input.trim() === "") return null;
  const n = Number(input);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100);
}
