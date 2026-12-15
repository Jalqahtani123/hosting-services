import { Bed, Box, Castle, Crown, Flame, Gem, Globe, Heart, Mountain, Network, Pickaxe, Shield, Skull, Sparkles, Sword, Swords, Target, Trophy, Users, Zap, type LucideIcon } from "lucide-react";

/** Curated icon set admins can pick for a network mode. */
export const NETWORK_ICONS: Record<string, LucideIcon> = {
  Network, Castle, Swords, Box, Heart, Sword, Shield, Crown, Trophy, Flame, Gem, Mountain, Pickaxe, Skull, Sparkles, Target, Zap, Globe, Bed, Users,
};

export const NETWORK_ICON_NAMES = Object.keys(NETWORK_ICONS);

export function NetworkIcon({ name, className, style }: { name: string; className?: string; style?: React.CSSProperties }) {
  const Icon = NETWORK_ICONS[name] ?? Swords;
  return <Icon className={className} style={style} aria-hidden />;
}

const HEX = /^#[0-9a-fA-F]{6}$/;
export const isHexColor = (v: string) => HEX.test(v);
/** Safe CSS color for inline styles — falls back to emerald for anything that isn't #rrggbb. */
export const safeAccent = (v: string | null | undefined) => (v && HEX.test(v) ? v : "#10b981");
