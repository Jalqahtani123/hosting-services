/** Referral reward calculator (minor units). Friend count is clamped to the slider range 1–20. */
export function referralEarnings(friends: number, rewardPerFriend: number): number {
  const n = Math.min(20, Math.max(0, Math.floor(Number.isFinite(friends) ? friends : 0)));
  return n * Math.max(0, Math.round(rewardPerFriend));
}
