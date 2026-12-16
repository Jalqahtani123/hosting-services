import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { cleanHits, essentialsFor, ESSENTIAL_PLUGINS, isClientOnly } from "@/lib/addon-catalog";
import { PLATFORM_FEATURES } from "@/lib/platform-features";
import { dedupePackages } from "@/lib/packages";

const hit = (slug: string, title: string, downloads = 1000, description = "A useful description") => ({ slug, title, description, downloads, icon: null });

describe("addon catalog", () => {
  it("drops client-only mods", () => {
    for (const s of ["sodium", "iris", "optifine", "mouse-tweaks"]) expect(isClientOnly({ slug: s, title: s })).toBe(true);
    expect(cleanHits([hit("sodium", "Sodium"), hit("lithium", "Lithium")]).map((h) => h.slug)).toEqual(["lithium"]);
  });
  it("trusts Modrinth's server_side flag over the title", () => {
    expect(isClientOnly({ slug: "fps-boost-plugin", title: "FPS Boost" }, "required")).toBe(false);
    expect(isClientOnly({ slug: "x", title: "X" }, "unsupported")).toBe(true);
  });
  it("de-duplicates by title (most downloaded wins), removes empty and spam entries", () => {
    const out = cleanHits([hit("worldedit", "WorldEdit", 500), hit("worldedit-fork", "World Edit", 900), hit("empty", "Empty", 1000, ""), hit("spam", "Spam", 3), hit("", "No slug")]);
    expect(out.map((h) => h.slug)).toEqual(["worldedit-fork"]);
  });
  it("Essentials lists the seven curated plugins once each", () => {
    expect(ESSENTIAL_PLUGINS.map((p) => p.name)).toEqual(["LuckPerms", "EssentialsX", "ViaVersion", "GeyserMC", "BlueMap", "Spark", "Chunky"]);
    expect(new Set(ESSENTIAL_PLUGINS.map((p) => p.slug)).size).toBe(ESSENTIAL_PLUGINS.length);
    expect(essentialsFor(true, "FORGE").some((m) => m.slug === "fabric-api")).toBe(false);
    expect(essentialsFor(true, "FABRIC").some((m) => m.slug === "fabric-api")).toBe(true);
  });
  it("the search request asks Modrinth for server-compatible projects only", () => {
    expect(readFileSync("src/lib/modrinth.ts", "utf8")).toContain("server_side:required");
  });
});

describe("storefront and overview cleanup", () => {
  it("the feature grid has seven unique real features", () => {
    expect(PLATFORM_FEATURES).toHaveLength(7);
    expect(new Set(PLATFORM_FEATURES.map((f) => f.id)).size).toBe(7);
    expect(new Set(PLATFORM_FEATURES.map((f) => f.title)).size).toBe(7);
    expect(PLATFORM_FEATURES.every((f) => f.description.length > 20 && f.description.length < 120)).toBe(true);
  });
  it("identical plans collapse to one", () => {
    const p = { name: "Pro", ramGb: 4, priceMinor: 6000 };
    expect(dedupePackages([p, { ...p, name: " pro " }, { ...p, ramGb: 8 }])).toHaveLength(2);
  });
  it("the server overview shows each stat once", () => {
    const header = readFileSync("src/components/panel/header.tsx", "utf8");
    expect(header).toContain("<ServerSummary");
    expect(header).not.toContain("HeaderSparklines");
    expect((header.match(/header-ip-port/g) ?? []).length).toBe(0);
    const sidebar = readFileSync("src/components/panel/right-sidebar.tsx", "utf8");
    expect(sidebar).not.toContain("ConnectAddresses");
    expect(sidebar).not.toContain("Server info");
    const summary = readFileSync("src/components/panel/header-summary.tsx", "utf8");
    for (const id of ["header-domain", "header-ip-port", "header-players", "summary-tps", "summary-cpu", "summary-ram", "summary-disk"]) expect((summary.match(new RegExp(`"${id}"`, "g")) ?? []).length).toBe(1);
  });
});
