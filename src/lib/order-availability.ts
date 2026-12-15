/** Pure decision: can customers pick a plan right now, or should the order form be replaced by the waitlist card? */
export type AvailabilityInput = {
  remainingSlots: number;
  remainingRamGb: number;
  /** Customer hosting spots left (the strict sellable limit); omit when unknown */
  spotsRemaining?: number;
  /** Smallest RAM the cheapest option needs (slider min, or the smallest visible package) */
  minOrderRamGb?: number;
};

export type Availability = { state: "open" } | { state: "waitlist"; reason: "slots" | "ram" | "spots" };

export function orderAvailability(c: AvailabilityInput): Availability {
  if (c.spotsRemaining !== undefined && c.spotsRemaining < 1) return { state: "waitlist", reason: "spots" };
  if (c.remainingSlots < 1) return { state: "waitlist", reason: "slots" };
  if (c.remainingRamGb < 1 || c.remainingRamGb < (c.minOrderRamGb ?? 1)) return { state: "waitlist", reason: "ram" };
  return { state: "open" };
}
