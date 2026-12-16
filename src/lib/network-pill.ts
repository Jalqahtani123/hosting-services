/** Summary for the hero's live network pill, derived only from the visible showcase modes (pure, unit-tested). Never invents numbers. */
import type { StoreNetworkMode } from "./store-types";

export type NetworkPillData = {
  /** "up" when at least one mode reports online, otherwise "down" (maintenance) */
  state: "up" | "down";
  onlineServers: number;
  totalServers: number;
  /** the address players should join: featured online mode first, then any online mode, then the first mode with an address */
  address: string | null;
};

type ModeLike = Pick<StoreNetworkMode, "online" | "isFeatured" | "connectAddress">;

export function networkPill(modes: ModeLike[]): NetworkPillData | null {
  if (!modes.length) return null;
  const online = modes.filter((m) => m.online);
  const pick = online.find((m) => m.isFeatured && m.connectAddress.trim()) ?? online.find((m) => m.connectAddress.trim()) ?? modes.find((m) => m.connectAddress.trim());
  return {
    state: online.length > 0 ? "up" : "down",
    onlineServers: online.length,
    totalServers: modes.length,
    address: pick ? pick.connectAddress.trim() : null,
  };
}
