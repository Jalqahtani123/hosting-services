/** Homepage section model used by the storefront and the visual page builder. */

export const SECTION_TYPES = [
  "HeroBanner",
  "NetworkShowcase",
  "CustomRamBuilder",
  "AnnouncementBar",
  "LiveCapacityBanner",
  "GamePresetsShowcase",
  "FaqAccordion",
  "DiscordCommunityCta",
] as const;

export type SectionType = (typeof SECTION_TYPES)[number];

export type FaqItem = { q: string; a: string };

export type SectionProps = {
  title?: string;
  subtitle?: string;
  ctaText?: string;
  ctaHref?: string;
  secondaryText?: string;
  secondaryHref?: string;
  backgroundImage?: string;
  text?: string;
  tone?: "info" | "success" | "warning";
  link?: string;
  buttonText?: string;
  items?: FaqItem[];
};

export type HomepageSection = {
  id: string;
  type: SectionType;
  visible: boolean;
  props: SectionProps;
};

export const SECTION_LABELS: Record<SectionType, string> = {
  HeroBanner: "Hero Banner",
  NetworkShowcase: "Active Network Showcase",
  CustomRamBuilder: "Build-your-own Server (RAM builder)",
  AnnouncementBar: "Announcement Bar",
  LiveCapacityBanner: "Live Capacity Banner",
  GamePresetsShowcase: "Game Presets Showcase",
  FaqAccordion: "FAQ Accordion",
  DiscordCommunityCta: "Discord Community CTA",
};

/** Which editable fields each section exposes in the page builder. */
export const SECTION_FIELDS: Record<SectionType, (keyof SectionProps)[]> = {
  HeroBanner: ["title", "subtitle", "ctaText", "ctaHref", "secondaryText", "secondaryHref", "backgroundImage"],
  NetworkShowcase: ["title", "subtitle"],
  CustomRamBuilder: ["title", "subtitle"],
  AnnouncementBar: ["text", "tone", "link"],
  LiveCapacityBanner: ["title", "subtitle"],
  GamePresetsShowcase: ["title", "subtitle"],
  FaqAccordion: ["title", "items"],
  DiscordCommunityCta: ["title", "subtitle", "buttonText"],
};

export function defaultSectionProps(type: SectionType): SectionProps {
  switch (type) {
    case "HeroBanner":
      return {
        title: "Lag-free Minecraft hosting, built for PvP.",
        subtitle: "NVMe storage, instant setup, 1-click modpacks and a full control panel. Pay from your wallet — no cards needed.",
        ctaText: "Build your server",
        ctaHref: "#configurator",
        secondaryText: "See live network",
        secondaryHref: "#network",
      };
    case "NetworkShowcase":
      return { title: "Active DriftPVP Network", subtitle: "Join our live game modes — jump in with one IP." };
    case "CustomRamBuilder":
      return { title: "Build your own server", subtitle: "Pick your RAM — vCPU and NVMe scale automatically." };
    case "AnnouncementBar":
      return { text: "Instant setup on every order — pay straight from your wallet.", tone: "success", link: "" };
    case "LiveCapacityBanner":
      return { title: "Live capacity", subtitle: "Slots are limited per host to guarantee performance." };
    case "GamePresetsShowcase":
      return { title: "1-click presets", subtitle: "Launch a ready-to-play server in seconds." };
    case "FaqAccordion":
      return {
        title: "Frequently asked questions",
        items: [
          { q: "How do I pay?", a: "Add funds to your account wallet online (Apple Pay, Google Pay, NAPS, Visa or Mastercard), then order servers instantly from your balance." },
          { q: "Can I upload my own plugins and worlds?", a: "Yes — drag and drop .jar plugins, mods and .zip worlds straight into the web file manager." },
          { q: "Do you support cracked servers?", a: "You can toggle online-mode from the visual server.properties editor at any time." },
        ],
      };
    case "DiscordCommunityCta":
      return { title: "Join our Discord community", subtitle: "Get support, top up your wallet and meet other server owners.", buttonText: "Join Discord" };
  }
}

/** Sections on a fresh homepage, in order. */
export const DEFAULT_SECTION_ORDER: SectionType[] = ["HeroBanner", "NetworkShowcase", "CustomRamBuilder", "GamePresetsShowcase", "FaqAccordion", "DiscordCommunityCta"];

export function defaultHomepageSections(): HomepageSection[] {
  return DEFAULT_SECTION_ORDER.map((type, i) => ({
    id: `sec_${i}_${type}`,
    type,
    visible: true,
    props: defaultSectionProps(type),
  }));
}

/** Section types that may appear at most once on the homepage. */
export const SINGLETON_SECTION_TYPES: readonly string[] = ["NetworkShowcase", "CustomRamBuilder"];

/** Keeps only the first occurrence of every singleton section type (visible copies win over hidden ones). */
export function dedupeSingletonSections<T extends { type: string; visible?: boolean }>(list: T[]): T[] {
  const keep = new Map<string, T>();
  for (const s of list) {
    if (!SINGLETON_SECTION_TYPES.includes(s.type)) continue;
    const cur = keep.get(s.type);
    if (!cur || (cur.visible === false && s.visible !== false)) keep.set(s.type, s);
  }
  const out = list.filter((s) => !SINGLETON_SECTION_TYPES.includes(s.type) || keep.get(s.type) === s);
  return out.length === list.length ? list : out;
}

/**
 * Normalises stored homepage sections: drops unknown / removed types (PlanCardsGrid, CustomSliderConfigurator, …) and makes sure
 * NetworkShowcase and CustomRamBuilder exist (inserted right after the HeroBanner, or first if there is none).
 */
export function parseSections(value: unknown): HomepageSection[] {
  if (!Array.isArray(value) || value.length === 0) return defaultHomepageSections();
  let list: HomepageSection[] = value
    .filter((s): s is HomepageSection => !!s && typeof s === "object" && (SECTION_TYPES as readonly string[]).includes((s as HomepageSection).type))
    .map((s) => ({ id: String(s.id), type: s.type, visible: s.visible !== false, props: { ...defaultSectionProps(s.type), ...(s.props ?? {}) } }));
  if (list.length === 0) return defaultHomepageSections();
  list = dedupeSingletonSections(list);
  const missing = (["NetworkShowcase", "CustomRamBuilder"] as const).filter((t) => !list.some((s) => s.type === t));
  if (missing.length) {
    const at = list.findIndex((s) => s.type === "HeroBanner") + 1;
    list.splice(
      at,
      0,
      ...missing.map((type) => ({ id: `sec_auto_${type}`, type, visible: true, props: defaultSectionProps(type) })),
    );
  }
  return list;
}
