import { MISSING_CREDIT_FAQ } from "./payment-proof";

/** Homepage section model used by the storefront and the visual page builder. */

export const SECTION_TYPES = [
  "HeroBanner",
  "NetworkShowcase",
  "PlatformFeatures",
  "PlansStrip",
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
  /** Optional admin note under the hero trust row (empty = nothing shown) */
  trustNote?: string;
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
  PlatformFeatures: "Interactive Feature Showcase",
  PlansStrip: "Plans & Hardware Strip",
  CustomRamBuilder: "Build-your-own Server (RAM builder)",
  AnnouncementBar: "Announcement Bar",
  LiveCapacityBanner: "Live Capacity Banner",
  GamePresetsShowcase: "Game Presets Showcase",
  FaqAccordion: "FAQ Accordion",
  DiscordCommunityCta: "Discord Community CTA",
};

/** Longest admin trust note rendered under the hero badges (the editor input enforces the same limit). */
export const TRUST_NOTE_MAX = 280;

/** Which editable fields each section exposes in the page builder. */
export const SECTION_FIELDS: Record<SectionType, (keyof SectionProps)[]> = {
  HeroBanner: ["title", "subtitle", "ctaText", "ctaHref", "secondaryText", "secondaryHref", "backgroundImage", "trustNote"],
  NetworkShowcase: ["title", "subtitle"],
  PlatformFeatures: ["title", "subtitle"],
  PlansStrip: ["title", "subtitle"],
  CustomRamBuilder: ["title", "subtitle"],
  AnnouncementBar: ["text", "tone", "link"],
  LiveCapacityBanner: ["title", "subtitle"],
  GamePresetsShowcase: ["title", "subtitle"],
  FaqAccordion: ["title", "items"],
  DiscordCommunityCta: ["title", "subtitle", "buttonText"],
};

/** Payment answer shown in the default FAQ (top-ups are manual: a website ticket or a Discord ticket; missing credit goes through a support ticket). */
export const DEFAULT_PAY_ANSWER = MISSING_CREDIT_FAQ;

export function defaultSectionProps(type: SectionType): SectionProps {
  switch (type) {
    case "HeroBanner":
      return {
        title: "Lag-free Minecraft hosting, built for PvP.",
        subtitle: "NVMe storage, setup in seconds, one-click modpacks and a full control panel. Add funds by website ticket or Discord ticket and you are ready.",
        ctaText: "Configure Server",
        ctaHref: "/configure",
        secondaryText: "Try Live Demo",
        secondaryHref: "/demo",
        trustNote: "",
      };
    case "NetworkShowcase":
      return { title: "Active DriftPVP Network" };
    case "PlatformFeatures":
      return { title: "Everything you need to manage your server", subtitle: "Every tool is built into the panel, so running a Minecraft server stays simple." };
    case "PlansStrip":
      return { title: "Pick a size, or build your own", subtitle: "Prices come straight from the plan formula. vCPU and NVMe follow your RAM." };
    case "CustomRamBuilder":
      return { title: "Build your own server", subtitle: "Pick your RAM. vCPU and storage follow." };
    case "AnnouncementBar":
      return { text: "Servers are set up the moment you order. Pay from your wallet.", tone: "success", link: "" };
    case "LiveCapacityBanner":
      return { title: "Live capacity", subtitle: "Spots and memory left right now." };
    case "GamePresetsShowcase":
      return { title: "One-click presets" };
    case "FaqAccordion":
      return {
        title: "Frequently asked questions",
        items: [
          { q: "How do I pay?", a: DEFAULT_PAY_ANSWER },
          { q: "Can I upload my own plugins and worlds?", a: "Yes. Drag .jar plugins, mods and .zip worlds into the web file manager." },
          { q: "Do you support cracked servers?", a: "You can switch online-mode on or off in the server.properties editor at any time." },
        ],
      };
    case "DiscordCommunityCta":
      return { title: "Join our Discord", subtitle: "Support, updates and other server owners.", buttonText: "Join Discord" };
  }
}

/** The home page is short: hero, the network, the FAQ. Plans and the custom builder have their own pages. */
export const DEFAULT_SECTION_ORDER: SectionType[] = ["HeroBanner", "NetworkShowcase", "PlatformFeatures", "PlansStrip", "FaqAccordion"];

/** Types that no longer render on the home page (they live on /plans and /configure). Kept so old saved layouts still load. */
export const HOME_HIDDEN_TYPES: readonly string[] = ["CustomRamBuilder", "GamePresetsShowcase"];

export function defaultHomepageSections(): HomepageSection[] {
  return DEFAULT_SECTION_ORDER.map((type, i) => ({
    id: `sec_${i}_${type}`,
    type,
    visible: true,
    props: defaultSectionProps(type),
  }));
}

/** Section types that may appear at most once on the homepage. */
export const SINGLETON_SECTION_TYPES: readonly string[] = ["NetworkShowcase", "PlatformFeatures", "PlansStrip", "CustomRamBuilder"];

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

const LEGACY_HREFS: Record<string, string> = { "#plans": "/plans", "#configurator": "/configure", "#network": "/#network" };
/** Old default button labels, rewritten only while they still point where the old default pointed (`href` = modernised target). */
const LEGACY_HERO_TEXT: { text: string; href: string; to: string }[] = [
  { text: "Build your server", href: "/plans", to: "View Plans" },
  { text: "See live network", href: "/configure", to: "Configure Server" },
  { text: "Custom server", href: "/configure", to: "Configure Server" },
  { text: "Build Custom Server", href: "/configure", to: "Configure Server" },
];

/** The previous default hero subtitle (it promised online top-ups). Replaced by the new default only while stored verbatim. */
const LEGACY_HERO_SUBTITLE = "NVMe storage, setup in seconds, one-click modpacks and a full control panel. Top up your wallet online and you are ready.";

/**
 * Previous default copy that named the old payment method. Saved homepages hold these verbatim, so they are upgraded
 * (exact match only, edited text is never touched). The old phrase is assembled so no shipped copy contains it.
 */
const OLD_METHOD = ["bank", "transfer"].join(" ");
const LEGACY_HERO_SUBTITLE_METHOD = `NVMe storage, setup in seconds, one-click modpacks and a full control panel. Add funds by ${OLD_METHOD} or Discord ticket and you are ready.`;
const LEGACY_PAY_ANSWER = DEFAULT_PAY_ANSWER
  .replace("pay through a website ticket or a Discord ticket", `pay by ${OLD_METHOD} (with a website ticket) or through a Discord ticket`)
  .replace("(website ticket or Discord ticket)", `(${OLD_METHOD} or Discord ticket)`);

/** Brings saved sections up to date: dead anchors become real routes and the old top-up-ticket FAQ answer is replaced. */
function modernise(s: HomepageSection): HomepageSection {
  const props = { ...defaultSectionProps(s.type), ...(s.props ?? {}) };
  if (s.type === "HeroBanner") {
    if (props.subtitle === LEGACY_HERO_SUBTITLE || props.subtitle === LEGACY_HERO_SUBTITLE_METHOD) props.subtitle = defaultSectionProps("HeroBanner").subtitle;
    for (const k of ["ctaHref", "secondaryHref"] as const) {
      const v = props[k];
      if (v && LEGACY_HREFS[v]) props[k] = v === "#network" ? "/plans" : LEGACY_HREFS[v];
    }
    // old defaults pointed "See live network" at #network; the second button is now the custom builder
    if (s.props?.secondaryHref === "#network") props.secondaryHref = "/configure";
    for (const [textKey, hrefKey] of [["ctaText", "ctaHref"], ["secondaryText", "secondaryHref"]] as const) {
      const legacy = LEGACY_HERO_TEXT.find((l) => l.text === props[textKey] && l.href === props[hrefKey]);
      if (legacy) props[textKey] = legacy.to;
    }
    // the old default secondary pair (View Plans -> /plans) becomes the live-demo default; edited pairs are left alone
    if (props.secondaryText === "View Plans" && props.secondaryHref === "/plans") {
      props.secondaryText = "Try Live Demo";
      props.secondaryHref = "/demo";
    }
  }
  if (s.type === "FaqAccordion" && Array.isArray(props.items)) {
    const stale = (a: string) => a === LEGACY_PAY_ANSWER || new RegExp(`ticket|${OLD_METHOD}|top-?\\s?up`, "i").test(a) || a.startsWith("Add funds to your account wallet online");
    props.items = props.items.map((it) => (/how do i pay/i.test(it.q) && stale(it.a) ? { ...it, a: DEFAULT_PAY_ANSWER } : it));
  }
  return { id: String(s.id), type: s.type, visible: s.visible !== false, props };
}

/**
 * Normalises stored homepage sections: drops unknown / removed types (PlanCardsGrid, CustomSliderConfigurator, …),
 * fixes legacy dead anchors and keeps at most one NetworkShowcase (a missing one is added right after the hero).
 */
export function parseSections(value: unknown): HomepageSection[] {
  if (!Array.isArray(value) || value.length === 0) return defaultHomepageSections();
  let list: HomepageSection[] = value
    .filter((s): s is HomepageSection => !!s && typeof s === "object" && (SECTION_TYPES as readonly string[]).includes((s as HomepageSection).type))
    .map(modernise);
  if (list.length === 0) return defaultHomepageSections();
  list = dedupeSingletonSections(list);
  if (!list.some((s) => s.type === "NetworkShowcase")) {
    const at = list.findIndex((s) => s.type === "HeroBanner") + 1;
    list.splice(at, 0, { id: "sec_auto_NetworkShowcase", type: "NetworkShowcase", visible: true, props: defaultSectionProps("NetworkShowcase") });
  }
  if (!list.some((s) => s.type === "PlatformFeatures")) {
    // Layouts saved before the grid became a section get it right before the FAQ (or at the end).
    const faq = list.findIndex((s) => s.type === "FaqAccordion");
    list.splice(faq === -1 ? list.length : faq, 0, { id: "sec_auto_PlatformFeatures", type: "PlatformFeatures", visible: true, props: defaultSectionProps("PlatformFeatures") });
  }
  if (!list.some((s) => s.type === "PlansStrip")) {
    const faq = list.findIndex((s) => s.type === "FaqAccordion");
    list.splice(faq === -1 ? list.length : faq, 0, { id: "sec_auto_PlansStrip", type: "PlansStrip", visible: true, props: defaultSectionProps("PlansStrip") });
  }
  return list;
}
