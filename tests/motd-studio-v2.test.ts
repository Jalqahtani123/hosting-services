import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  BEDROCK_NAME_MAX, MOTD_LINE_MAX, MOTD_TEMPLATES, MOTD_TOTAL_MAX, centerLine, fillTemplate, fromBedrockServerName, fromPropertiesMotd, historyInit, historyPush, historyRedo, historySeal, historyUndo,
  motdPreviewModel, motdProblemMessage, motdVisibleLength, stripMotd, toBedrockServerName, toPropertiesMotd, validateMotd,
} from "@/lib/motd";
import { DICT } from "@/lib/i18n-dict";
import { localizeMessage } from "@/lib/error-i18n";

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");

describe("MOTD limits", () => {
  it("one truth: 59 visible characters per line, 118 in total, codes do not count", () => {
    expect(MOTD_LINE_MAX).toBe(59);
    expect(MOTD_TOTAL_MAX).toBe(118);
    expect(motdVisibleLength("&a&l" + "x".repeat(59))).toBe(59);
    expect(validateMotd("&a" + "x".repeat(59), "y".repeat(59))).toEqual([]);
    expect(validateMotd("x".repeat(60), "y".repeat(61))).toEqual([{ kind: "line", line: 1, over: 1 }, { kind: "line", line: 2, over: 2 }]);
  });
  it("counts characters outside the BMP once", () => {
    expect(motdVisibleLength("😀😀")).toBe(2);
  });
  it("Bedrock has one plain name of at most 59 characters", () => {
    expect(validateMotd("x".repeat(BEDROCK_NAME_MAX), "", "BEDROCK")).toEqual([]);
    expect(validateMotd("x".repeat(BEDROCK_NAME_MAX + 2), "", "BEDROCK")).toEqual([{ kind: "name", over: 2 }]);
    expect(toBedrockServerName("&a&lMy;  Server\n")).toBe("My Server");
    const emoji = toBedrockServerName("😀".repeat(80));
    expect(Array.from(emoji)).toHaveLength(BEDROCK_NAME_MAX);
    expect(emoji).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/); // never a cut surrogate pair
    expect(fromBedrockServerName("My Server")).toEqual(["My Server", ""]);
  });
  it("messages say how far over the limit the text is and localize into Arabic", () => {
    const m = motdProblemMessage({ kind: "line", line: 2, over: 3 });
    expect(m).toBe("MOTD line 2 is 3 characters over the 59 visible character limit");
    expect(localizeMessage("ar", m)).toMatch(/[\u0600-\u06FF]/);
    expect(localizeMessage("ar", motdProblemMessage({ kind: "name", over: 1 }))).toMatch(/[\u0600-\u06FF]/);
  });
  it("no longer mentions the old 45 / about 59 numbers", () => {
    expect(read("src/components/panel/motd-studio.tsx")).not.toMatch(/\b45\b/);
    expect(read("src/components/panel/motd-studio.tsx")).toContain("maxLength={MOTD_INPUT_MAX}");
    expect(DICT["panel.tools.motd.chars"].en).not.toContain("45");
    expect(read("src/actions/tools.ts")).not.toContain("about 59");
  });
});

describe("properties escaping", () => {
  it("round-trips backslashes, Arabic and section signs", () => {
    const l1 = "&aمرحباً \\n بك";
    const l2 = "&7a\\b §c done";
    const v = toPropertiesMotd(l1, l2);
    expect(v).toMatch(/^[\x20-\x7e]+$/); // pure ASCII, safe for any server file encoding
    expect(fromPropertiesMotd(v)).toEqual([l1, "&7a\\b &c done"]);
  });
  it("a centred line keeps its padding: leading and trailing spaces are written as \\u0020", () => {
    const v = toPropertiesMotd(centerLine("&aHi"), "  x ");
    expect(v.startsWith("\\u0020")).toBe(true);
    expect(v).not.toMatch(/(^| )\s/);
    expect(fromPropertiesMotd(v)).toEqual([centerLine("&aHi"), "  x "]);
    expect(toPropertiesMotd("a b", "c d")).toBe("a b\\nc d"); // inner spaces stay plain
  });
  it("keeps the documented format and an empty second line", () => {
    expect(toPropertiesMotd("&aOne", "&eTwo")).toBe("\\u00A7aOne\\n\\u00A7eTwo");
    expect(toPropertiesMotd("&aOne", "  ")).toBe("\\u00A7aOne");
    expect(fromPropertiesMotd("A\nB")).toEqual(["A", "B"]);
  });
});

describe("templates", () => {
  it("every template has EN and AR names, fits the limits for any server name and uses only the 16 classic colours", () => {
    expect(MOTD_TEMPLATES.length).toBeGreaterThanOrEqual(5);
    for (const t of MOTD_TEMPLATES) {
      const d = DICT[`panel.tools.motd.tpl.${t.id}`];
      expect(d.en, t.id).toBeTruthy();
      expect(d.ar, t.id).toMatch(/[\u0600-\u06FF]/);
      for (const name of ["x", "A".repeat(80), "My Server"]) {
        const [a, b] = fillTemplate(t, name);
        expect(validateMotd(a, b), `${t.id} ${name.length}`).toEqual([]);
        expect(a + b).not.toContain("{name}");
      }
      for (const line of t.lines) for (const m of line.matchAll(/&(.)/g)) expect("0123456789abcdefklmnor").toContain(m[1]);
    }
  });
  it("strips formatting characters from the server name", () => {
    expect(stripMotd(fillTemplate(MOTD_TEMPLATES[0], "&cEvil§k")[0])).toContain("cEvilk");
  });
});

describe("centering and preview model", () => {
  it("centerLine pads by visible length and is idempotent", () => {
    const c = centerLine("&aHello");
    expect(c.length - c.trimStart().length).toBe(Math.floor((59 - 5) / 2));
    expect(centerLine(c)).toBe(c);
    expect(centerLine("x".repeat(80))).toBe("x".repeat(80));
  });
  it("Bedrock preview drops the obfuscated effect, Java keeps it", () => {
    const java = motdPreviewModel(["&kAB", "&7x"], "java");
    const bed = motdPreviewModel(["&kAB", "&7x"], "bedrock");
    expect(java[0].segments[0].obfuscated).toBe(true);
    expect(bed[0].segments[0].obfuscated).toBe(false);
    expect(bed[1].segments[0].color).toBe("#AAAAAA");
  });
});

describe("undo / redo history", () => {
  it("collapses a typing run into one step and undoes and redoes", () => {
    let h = historyInit(["a", ""]);
    h = historyPush(h, ["ab", ""], true);
    h = historyPush(h, ["abc", ""], true);
    expect(h.past).toHaveLength(1);
    h = historySeal(h);
    h = historyPush(h, ["abcd", ""], true);
    expect(h.past).toHaveLength(2);
    h = historyUndo(h);
    expect(h.present).toEqual(["abc", ""]);
    h = historyUndo(h);
    expect(h.present).toEqual(["a", ""]);
    expect(historyUndo(h)).toBe(h);
    h = historyRedo(h);
    expect(h.present).toEqual(["abc", ""]);
    h = historyPush(h, ["x", ""]);
    expect(h.future).toEqual([]);
    expect(historyRedo(h)).toBe(h);
  });
  it("ignores no-op edits and caps the history", () => {
    let h = historyInit(["a", ""]);
    expect(historyPush(h, ["a", ""])).toBe(h);
    for (let i = 0; i < 150; i++) h = historyPush(h, [String(i), ""]);
    expect(h.past.length).toBe(100);
  });
});

describe("studio wiring", () => {
  const studio = read("src/components/panel/motd-studio.tsx");
  it("inputs and the preview stay left-to-right, the legend and gradient keep classic colours", () => {
    expect(studio.match(/dir="ltr" className=\{cn\("input min-w-0 flex-1 text-start font-mono"/)).not.toBeNull();
    expect(read("src/components/panel/motd-preview.tsx")).toContain('dir="ltr"');
    expect(studio).toContain("gradientText(");
    expect(studio).toContain("COLOR_CODES.map");
  });
  it("animates obfuscated text only when motion is allowed", () => {
    expect(read("src/components/panel/motd-preview.tsx")).toContain("prefers-reduced-motion: reduce");
  });
  it("the save action validates with the shared limits and writes server-name on Bedrock", () => {
    const actions = read("src/actions/tools.ts");
    expect(actions).toContain("validateMotd(line1, line2");
    expect(actions).toContain('"server-name": toBedrockServerName(line1)');
    expect(actions).toContain('assertServerPerm(serverId, user, "properties")');
  });
  it("the Bedrock edition and Geyser flag reach the studio", () => {
    const panel = read("src/components/panel/server-panel.tsx");
    expect(panel).toContain("edition={server.edition} bedrockEnabled={server.bedrockEnabled}");
  });
});
