import { describe, expect, it } from "vitest";
import { parseSections, defaultSectionProps } from "../src/lib/sections";
import { localizeSections } from "../src/lib/i18n-dict";

const sec = (id: string, type: string, visible = true) => ({ id, type, visible, props: defaultSectionProps(type as never) });
const count = (l: { type: string }[], t: string) => l.filter((s) => s.type === t).length;

describe("homepage sections singletons", () => {
  const dup = [sec("a", "HeroBanner"), sec("b", "NetworkShowcase"), sec("c", "NetworkShowcase"), sec("d", "CustomRamBuilder"), sec("e", "CustomRamBuilder")];
  it("parseSections keeps one NetworkShowcase and one CustomRamBuilder", () => {
    const out = parseSections(dup);
    expect(count(out, "NetworkShowcase")).toBe(1);
    expect(count(out, "CustomRamBuilder")).toBe(1);
  });
  it("parseSections inserts missing singletons exactly once", () => {
    const out = parseSections([sec("a", "HeroBanner"), sec("f", "FaqAccordion")]);
    expect(count(out, "NetworkShowcase")).toBe(1);
    // the custom builder has its own page now, so it is no longer added to the home page
    expect(count(out, "CustomRamBuilder")).toBe(0);
  });
  it("prefers a visible copy over a hidden one", () => {
    const out = parseSections([sec("a", "HeroBanner"), sec("h", "NetworkShowcase", false), sec("v", "NetworkShowcase", true), sec("d", "CustomRamBuilder")]);
    expect(out.filter((s) => s.type === "NetworkShowcase").map((s) => s.id)).toEqual(["v"]);
  });
  it("localizeSections never yields a duplicate singleton in en or ar", () => {
    for (const lang of ["en", "ar"] as const) {
      const out = localizeSections(dup as never, { b: { title: "x" } }, lang);
      expect(count(out, "NetworkShowcase")).toBe(1);
      expect(count(out, "CustomRamBuilder")).toBe(1);
    }
  });
});
