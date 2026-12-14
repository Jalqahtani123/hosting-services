/** Homepage section model used by the storefront and the visual page builder. */

export const SECTION_TYPES = [
  "HeroBanner",
  "AnnouncementBar",
  "LiveCapacityBanner",
  "PlanCardsGrid",
  "CustomSliderConfigurator",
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
  AnnouncementBar: "Announcement Bar",
  LiveCapacityBanner: "Live Capacity Banner",
  PlanCardsGrid: "Plan Cards Grid",
  CustomSliderConfigurator: "Custom Slider Configurator",
  GamePresetsShowcase: "Game Presets Showcase",
  FaqAccordion: "FAQ Accordion",
  DiscordCommunityCta: "Discord Community CTA",
};

/** Which editable fields each section exposes in the page builder. */
export const SECTION_FIELDS: Record<SectionType, (keyof SectionProps)[]> = {
  HeroBanner: ["title", "subtitle", "ctaText", "ctaHref", "secondaryText", "secondaryHref", "backgroundImage"],
  AnnouncementBar: ["text", "tone", "link"],
  LiveCapacityBanner: ["title", "subtitle"],
  PlanCardsGrid: ["title", "subtitle"],
  CustomSliderConfigurator: ["title", "subtitle"],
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
        ctaText: "View Plans",
        ctaHref: "#plans",
        secondaryText: "Build a custom server",
        secondaryHref: "#configurator",
      };
    case "AnnouncementBar":
      return { text: "Launch week: use code LAUNCH20 for 20% off your first month!", tone: "success", link: "" };
    case "LiveCapacityBanner":
      return { title: "Live capacity", subtitle: "Slots are limited per host to guarantee performance." };
    case "PlanCardsGrid":
      return { title: "Pick your plan", subtitle: "Every plan includes DDoS protection, NVMe storage and full file access." };
    case "CustomSliderConfigurator":
      return { title: "Build your own server", subtitle: "Pick exactly the RAM, CPU and storage you need." };
    case "GamePresetsShowcase":
      return { title: "1-click presets", subtitle: "Launch a ready-to-play server in seconds." };
    case "FaqAccordion":
      return {
        title: "Frequently asked questions",
        items: [
          { q: "How do I pay?", a: "Top up your account wallet via a Top-Up ticket, then order servers instantly from your balance." },
          { q: "Can I upload my own plugins and worlds?", a: "Yes — drag and drop .jar plugins, mods and .zip worlds straight into the web file manager." },
          { q: "Do you support cracked servers?", a: "You can toggle online-mode from the visual server.properties editor at any time." },
        ],
      };
    case "DiscordCommunityCta":
      return { title: "Join our Discord community", subtitle: "Get support, top up your wallet and meet other server owners.", buttonText: "Join Discord" };
  }
}

export function defaultHomepageSections(): HomepageSection[] {
  return SECTION_TYPES.map((type, i) => ({
    id: `sec_${i}_${type}`,
    type,
    visible: true,
    props: defaultSectionProps(type),
  }));
}

export function parseSections(value: unknown): HomepageSection[] {
  if (!Array.isArray(value) || value.length === 0) return defaultHomepageSections();
  return value
    .filter((s): s is HomepageSection => !!s && typeof s === "object" && SECTION_TYPES.includes((s as HomepageSection).type))
    .map((s) => ({ id: String(s.id), type: s.type, visible: s.visible !== false, props: { ...defaultSectionProps(s.type), ...(s.props ?? {}) } }));
}
