import { describe, expect, it } from "vitest";
import { parseProperties, updateProperties } from "@/lib/properties";
import { parseCsv } from "@/lib/csv";
import { parseSections, defaultHomepageSections, SECTION_TYPES } from "@/lib/sections";
import { versionsFor, JAVA_VERSIONS } from "@/lib/minecraft";
import { jvmFlags } from "@/lib/jvm";

describe("server.properties", () => {
  const text = "#Minecraft server properties\n#comment\nmotd=Hello\npvp=true\nmax-players=20\n";

  it("parses key/value pairs and skips comments", () => {
    expect(parseProperties(text)).toEqual({ motd: "Hello", pvp: "true", "max-players": "20" });
  });

  it("updates in place, preserves comments and appends new keys", () => {
    const out = updateProperties(text, { pvp: "false", "online-mode": "false" });
    expect(out).toContain("#comment");
    expect(out).toContain("pvp=false");
    expect(out.indexOf("pvp=false")).toBeLessThan(out.indexOf("max-players"));
    expect(out.trim().endsWith("online-mode=false")).toBe(true);
  });
});

describe("csv importer", () => {
  it("parses quoted fields, commas and escaped quotes", () => {
    const rows = parseCsv('name,numericIp,port\n"Server, One",1.2.3.4,25565\r\n"He said ""hi""",5.6.7.8,25566\n');
    expect(rows).toEqual([
      { name: "Server, One", numericIp: "1.2.3.4", port: "25565" },
      { name: 'He said "hi"', numericIp: "5.6.7.8", port: "25566" },
    ]);
  });

  it("returns no rows for header-only input", () => {
    expect(parseCsv("name,port\n")).toEqual([]);
  });
});

describe("storefront sections", () => {
  it("defaults to the network + RAM-builder homepage, without legacy plan/slider sections", () => {
    expect(defaultHomepageSections().map((s) => s.type)).toEqual(["HeroBanner", "NetworkShowcase", "PlatformFeatures", "PlansStrip", "FaqAccordion"]);
    expect(SECTION_TYPES).not.toContain("PlanCardsGrid");
    expect(SECTION_TYPES).not.toContain("CustomSliderConfigurator");
  });

  it("normalises legacy installs: drops removed types and inserts the network after the hero", () => {
    const out = parseSections([
      { id: "h", type: "HeroBanner", visible: true, props: {} },
      { id: "p", type: "PlanCardsGrid", visible: true, props: {} },
      { id: "c", type: "CustomSliderConfigurator", visible: true, props: {} },
      { id: "f", type: "FaqAccordion", visible: true, props: {} },
    ]);
    expect(out.map((s) => s.type)).toEqual(["HeroBanner", "NetworkShowcase", "PlatformFeatures", "PlansStrip", "FaqAccordion"]);
    // already present sections are not duplicated, hidden state is kept
    const keep = parseSections([
      { id: "r", type: "CustomRamBuilder", visible: false, props: {} },
      { id: "h", type: "HeroBanner", visible: true, props: {} },
    ]);
    expect(keep.map((s) => s.type)).toEqual(["CustomRamBuilder", "HeroBanner", "NetworkShowcase", "PlatformFeatures", "PlansStrip"]);
    expect(keep[0].visible).toBe(false);
    expect(parseSections([{ id: "p", type: "PlanCardsGrid" }]).map((s) => s.type)).toContain("HeroBanner");
  });

  it("drops unknown section types and fills missing props", () => {
    const out = parseSections([{ id: "x", type: "HeroBanner", visible: false, props: { title: "Hi" } }, { id: "y", type: "Nope" }]);
    expect(out.map((s) => s.type)).toEqual(["HeroBanner", "NetworkShowcase", "PlatformFeatures", "PlansStrip"]);
    expect(out[0].visible).toBe(false);
    expect(out[0].props.title).toBe("Hi");
    expect(out[0].props.ctaText).toBeTruthy();
  });
});

describe("minecraft catalog", () => {
  it("covers 1.8.9 through 1.21.11", () => {
    expect(JAVA_VERSIONS[0]).toBe("1.21.11");
    expect(JAVA_VERSIONS.at(-1)).toBe("1.8.9");
  });

  it("limits versions per software", () => {
    expect(versionsFor("NEOFORGE")).not.toContain("1.12.2");
    expect(versionsFor("FABRIC")).not.toContain("1.8.9");
    expect(versionsFor("VANILLA")).toContain("1.8.9");
    expect(versionsFor("VELOCITY")[0]).toMatch(/^3\./);
  });

  it("builds JVM flag sets", () => {
    expect(jvmFlags("AIKAR")).toContain("-XX:+UseG1GC");
    expect(jvmFlags("ZGC", "-Dfoo=1")).toEqual(expect.arrayContaining(["-XX:+UseZGC", "-XX:+ZGenerational", "-Dfoo=1"]));
    expect(jvmFlags("NONE")).toEqual([]);
  });
});
