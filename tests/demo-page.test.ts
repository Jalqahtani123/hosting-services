import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { DICT, translate } from "@/lib/i18n-dict";
import { PLATFORM_FEATURES } from "@/lib/platform-features";
import {
  DEMO_ADDRESS,
  DEMO_ADDONS,
  DEMO_CRASH_LOG,
  DEMO_PACKS,
  MAX_PACK_BYTES,
  diagnoseDemoCrash,
  formatBytes,
  formatDownloads,
  jarFileName,
  netherCalc,
  powerTransition,
  previewPackFile,
  runDemoCommand,
  sampleMetrics,
  smartRestartPreview,
} from "@/lib/demo-sim";
import { parseMotd } from "@/lib/motd";

const root = path.resolve(__dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const demoFiles = [
  "src/app/demo/page.tsx",
  // every pure demo module and every component in the demo folder (src/lib/demo-mode.ts is the unrelated server-side switch)
  ...["demo-sim", "demo-files", "demo-doctor"].map((f) => `src/lib/${f}.ts`),
  ...readdirSync(path.join(root, "src/components/demo")).map((f) => `src/components/demo/${f}`),
];

describe("demo module is isolated", () => {
  it("never imports prisma, server actions, server-only code, auth or settings", () => {
    for (const f of demoFiles) {
      const imports = read(f).match(/^\s*(?:import|export)[^;]*?from\s+["'][^"']+["']/gm) ?? [];
      for (const line of imports) {
        expect(line, f).not.toMatch(/prisma|@\/actions|\/actions\/|server-only|@\/auth|\/settings|\/db["']/);
      }
      expect(read(f), f).not.toMatch(/\bfetch\(|Math\.random|Date\.now|new Date\(/);
    }
  });
  it("scans every new demo module", () => {
    for (const f of ["src/lib/demo-sim.ts", "src/lib/demo-files.ts", "src/lib/demo-doctor.ts", "src/components/demo/nether-converter.tsx", "src/components/demo/demo-files-tab.tsx", "src/components/demo/demo-doctor.tsx"]) {
      expect(demoFiles, f).toContain(f);
    }
  });
  it("the shared converter and the page only import client-safe modules", () => {
    for (const f of ["src/components/demo/nether-converter.tsx", "src/app/demo/page.tsx"]) {
      expect(read(f), f).not.toMatch(/@\/lib\/i18n["']/); // that module is server-only; use i18n-dict
    }
  });
  it("is not covered by the auth middleware matcher", () => {
    const mw = read("src/middleware.ts");
    expect(mw.match(/matcher:\s*\[([^\]]*)\]/)?.[1] ?? "").not.toMatch(/demo/);
  });
  it("is marked noindex and the page file has no 'use server'", () => {
    expect(read("src/app/demo/page.tsx")).toMatch(/index:\s*false/);
    for (const f of demoFiles) expect(read(f)).not.toMatch(/["']use server["']/);
  });
});

describe("demo simulation", () => {
  it("power transitions follow the state machine", () => {
    expect(powerTransition("OFFLINE", "start")).toEqual({ during: "STARTING", after: "ONLINE" });
    expect(powerTransition("ONLINE", "restart")).toEqual({ during: "RESTARTING", after: "ONLINE" });
    expect(powerTransition("ONLINE", "stop")).toEqual({ during: "STOPPING", after: "OFFLINE" });
    expect(powerTransition("ONLINE", "start")).toBeNull();
    expect(powerTransition("STARTING", "stop")).toBeNull();
    expect(powerTransition("OFFLINE", "restart")).toBeNull();
  });
  it("metrics are deterministic and zero when offline", () => {
    expect(sampleMetrics("ONLINE", 4)).toEqual(sampleMetrics("ONLINE", 4));
    const m = sampleMetrics("ONLINE", 9);
    expect(m.tps).toBeLessThanOrEqual(20);
    expect(m.cpu).toBeGreaterThan(0);
    expect(sampleMetrics("OFFLINE", 3)).toEqual({ cpu: 0, ramMb: 0, tps: 0, players: 0 });
  });
  it("console commands", () => {
    const m = sampleMetrics("ONLINE", 0);
    expect(runDemoCommand("/help", "OFFLINE", m).lines.length).toBeGreaterThan(3);
    expect(runDemoCommand("/list", "ONLINE", m).lines[0]).toMatch(/Steve/);
    expect(runDemoCommand("tps", "ONLINE", m).lines[0]).toMatch(/TPS/);
    expect(runDemoCommand("/say hi all", "ONLINE", m).lines).toEqual(["[Server] hi all"]);
    expect(runDemoCommand("/say", "ONLINE", m).lines[0]).toMatch(/Usage/);
    expect(runDemoCommand("/op me", "ONLINE", m).unknown).toBe(true);
    expect(runDemoCommand("/list", "OFFLINE", m).lines[0]).toMatch(/not running/);
    expect(runDemoCommand("   ", "ONLINE", m).lines).toEqual([]);
  });
  it("crash log is diagnosed as out of memory", () => {
    expect(DEMO_CRASH_LOG.join("\n")).toMatch(/OutOfMemoryError/);
    expect(diagnoseDemoCrash()?.id).toBe("oom");
    expect(diagnoseDemoCrash(["all fine"])).toBeNull();
  });
  it("nether calculator converts both ways and rejects junk", () => {
    expect(netherCalc("toNether", "1200", "-800")).toBe("150, -100");
    expect(netherCalc("toOverworld", "150", "-100")).toBe("1200, -800");
    expect(netherCalc("toNether", "abc", "1")).toBeNull();
    expect(netherCalc("toOverworld", "99999999", "1")).toBeNull();
  });
  it("MOTD colour codes parse", () => {
    const segs = parseMotd("&6&lGold &aGreen");
    expect(segs[0]).toMatchObject({ text: "Gold ", color: "#FFAA00", bold: true });
    expect(segs[1]).toMatchObject({ text: "Green", color: "#55FF55" });
  });
  it("smart restart preview", () => {
    expect(smartRestartPreview("04:00", 5)?.map((s) => s.at)).toEqual(["03:55", "03:59", "04:00"]);
    expect(smartRestartPreview("00:02", 5)?.[0].at).toBe("23:57");
    expect(smartRestartPreview("25:00", 5)).toBeNull();
    expect(smartRestartPreview("nope", 5)).toBeNull();
  });
  it("addon and pack helpers", () => {
    expect(jarFileName("LuckPerms-5", true)).toBe("LuckPerms-5.jar");
    expect(jarFileName("LuckPerms-5", false)).toBe("LuckPerms-5.jar.disabled");
    expect(formatDownloads(4_800_000)).toBe("4.8M");
    expect(formatDownloads(262_000_000)).toBe("262M");
    expect(formatDownloads(12_400)).toBe("12K");
    expect(new Set([...DEMO_ADDONS, ...DEMO_PACKS].map((x) => x.source))).toEqual(new Set(["Modrinth", "CurseForge"]));
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(previewPackFile({ name: "a.zip", size: 2048 }).ok).toBe(true);
    expect(previewPackFile({ name: "a.rar", size: 2048 }).ok).toBe(false);
    expect(previewPackFile({ name: "a.zip", size: 0 }).ok).toBe(false);
    expect(previewPackFile({ name: "a.zip", size: MAX_PACK_BYTES + 1 }).ok).toBe(false);
    expect(DEMO_ADDRESS).toBe("demo-smp.driftpvp.fun:25601");
  });
});

describe("storefront i18n for the demo work", () => {
  const keys = ["demo.try", "trust.edge", "trust.edge.h", "trust.panel", "trust.panel.h", "footer.terms", "footer.privacy", "footer.refunds"];
  it("new keys exist in EN and AR", () => {
    for (const k of keys) {
      expect(DICT[k], k).toBeDefined();
      expect(DICT[k].ar.trim(), k).not.toBe("");
      expect(DICT[k].ar, k).not.toBe(DICT[k].en);
    }
  });
  it("every platform feature has an Arabic title and description", () => {
    for (const f of PLATFORM_FEATURES) {
      for (const s of ["t", "d"]) {
        const e = DICT[`pf.${f.id}.${s}`];
        expect(e, `${f.id}.${s}`).toBeDefined();
        expect(/[\u0600-\u06FF]/.test(e.ar)).toBe(true);
      }
      expect(translate("en", `pf.${f.id}.t`)).toBe(f.title);
      expect(translate("en", `pf.${f.id}.d`)).toBe(f.description);
    }
  });
  it("the unverified 'Attack protection' badge is gone from the hero", () => {
    const src = read("src/components/storefront/sections.tsx");
    expect(src).not.toMatch(/trust\.ddos|ShieldCheck/);
    for (const [k, v] of Object.entries(DICT)) {
      expect(v.en, k).not.toMatch(/attack protection|ddos shield/i);
    }
    expect(translate("en", "trust.edge")).toBe("Low-Latency Qatar Edge");
    expect(translate("ar", "trust.edge")).toBe("زمن استجابة منخفض من قطر");
  });
  it("hero and nav link to /demo", () => {
    expect(read("src/components/storefront/sections.tsx")).toMatch(/href="\/demo"/);
    expect(read("src/app/(store)/layout.tsx")).toMatch(/href="\/demo"/);
  });
});
