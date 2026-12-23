import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { DICT, translate } from "@/lib/i18n-dict";
import { defaultSectionProps } from "@/lib/sections";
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
  ...["demo-sim", "demo-files", "demo-doctor", "demo-fs", "demo-readonly"].map((f) => `src/lib/${f}.ts`),
  ...readdirSync(path.join(root, "src/components/demo")).map((f) => `src/components/demo/${f}`),
];

/** Resolves an import specifier to a file under src/, or null for packages (react, lucide-react, next/*). */
function resolveImport(from: string, spec: string): string | null {
  const base = spec.startsWith("@/") ? path.join("src", spec.slice(2)) : spec.startsWith(".") ? path.join(path.dirname(from), spec) : null;
  if (!base) return null;
  for (const c of [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts"), path.join(base, "index.tsx")]) {
    try {
      if (statSync(path.join(root, c)).isFile()) return c.split(path.sep).join("/");
    } catch {
      /* try the next candidate */
    }
  }
  return null;
}
/** Runtime imports only: `import type` and `export type` vanish at build time, so they cannot pull a module in. */
function runtimeImports(src: string): string[] {
  const out: string[] = [];
  // static imports, `export * from` / `export { x } from` re-exports, side-effect imports, dynamic import("...") and require("...")
  for (const m of src.matchAll(/^\s*(?:import|export)\s+(?!type\b)[^;]*?from\s+["']([^"']+)["']|^\s*import\s+["']([^"']+)["']|\bimport\(\s*["']([^"']+)["']\s*\)|\brequire\(\s*["']([^"']+)["']\s*\)/gm)) out.push(m[1] ?? m[2] ?? m[3] ?? m[4]);
  return out;
}
/** Everything the page can load at run time, following relative and "@/" imports transitively. */
function reachable(entry: string): Map<string, string[]> {
  const seen = new Map<string, string[]>();
  const queue = [entry];
  while (queue.length) {
    const f = queue.pop()!;
    if (seen.has(f)) continue;
    const specs = runtimeImports(read(f));
    seen.set(f, specs);
    for (const s of specs) {
      const r = resolveImport(f, s);
      if (r) queue.push(r);
    }
  }
  return seen;
}
/** Browser-side escape hatches nothing reachable from the demo may contain (network, storage, cookies, blob URLs, server actions). */
const FORBIDDEN_CODE = /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|localStorage|sessionStorage|indexedDB|document\.cookie|createObjectURL|["']use server["']/;
const FORBIDDEN = /prisma|@\/actions|\/actions\/|server-only|@\/auth|\/auth["']|\/settings|\/db["']|next\/headers|next-auth|\/provisioner/;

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
  it("nothing reachable from the page imports a server module, even through the real panel modules it reuses", () => {
    const graph = reachable("src/app/demo/page.tsx");
    expect(graph.size).toBeGreaterThan(25); // the walk really followed the imports (components, lib, real panel helpers)
    expect([...graph.keys()]).toContain("src/components/panel/tools.ts");
    expect([...graph.keys()]).toContain("src/components/server/code-editor.tsx");
    for (const [file, specs] of graph) {
      for (const s of specs) {
        // the page itself reads the lang cookie through next/headers; nothing else may
        if (file === "src/app/demo/page.tsx" && s === "next/headers") continue;
        expect(s, `${file} imports ${s}`).not.toMatch(FORBIDDEN);
      }
    }
  });
  it("no reachable module touches the network, storage, cookies or server actions", () => {
    for (const f of reachable("src/app/demo/page.tsx").keys()) expect(read(f), f).not.toMatch(FORBIDDEN_CODE);
  });
  it("the transitive check would notice dynamic imports, require, re-exports and escape hatches", () => {
    expect(runtimeImports('const m = await import("@/actions/server");')).toEqual(["@/actions/server"]);
    expect(runtimeImports("const m = require('server-only');")).toEqual(["server-only"]);
    expect(runtimeImports('export * from "@/lib/db";')).toEqual(["@/lib/db"]);
    expect(runtimeImports('export { a, b } from "@/actions/x";')).toEqual(["@/actions/x"]);
    expect(runtimeImports('export type { A } from "@/actions/x";')).toEqual([]);
    for (const bad of ["fetch('/x')", "new XMLHttpRequest()", "navigator.sendBeacon(u)", "new WebSocket(u)", "new EventSource(u)", "localStorage.x", "sessionStorage.x", "indexedDB.open", "document.cookie = 1", "URL.createObjectURL(b)", '"use server"']) expect(bad, bad).toMatch(FORBIDDEN_CODE);
  });
  it("the transitive check would notice a bad import", () => {
    expect(runtimeImports('import { x } from "@/actions/server";')).toEqual(["@/actions/server"]);
    expect(runtimeImports('import type { x } from "@/actions/server";')).toEqual([]);
    expect(runtimeImports('import "server-only";')).toEqual(["server-only"]);
    expect("@/actions/server").toMatch(FORBIDDEN);
    expect("@prisma/client").toMatch(FORBIDDEN);
  });
  it("scans every new demo module", () => {
    for (const f of ["src/lib/demo-sim.ts", "src/lib/demo-files.ts", "src/lib/demo-doctor.ts", "src/lib/demo-fs.ts", "src/lib/demo-readonly.ts", "src/components/demo/nether-converter.tsx", "src/components/demo/demo-plugins-tab.tsx", "src/components/demo/demo-file-manager.tsx", "src/components/demo/demo-readonly-tab.tsx", "src/components/demo/demo-chrome.tsx", "src/components/demo/demo-doctor.tsx", "src/components/demo/demo-chart.tsx", "src/components/demo/demo-move-dialog.tsx"]) {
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
  it("has no power state machine: the server is always online except for the crash simulation", () => {
    const src = read("src/lib/demo-sim.ts");
    expect(src).not.toMatch(/powerTransition|PowerAction|TRANSITIONS|isBusy|OFFLINE|STOPPING|RESTARTING/);
  });
  it("metrics are deterministic and zero when crashed", () => {
    expect(sampleMetrics("ONLINE", 4)).toEqual(sampleMetrics("ONLINE", 4));
    const m = sampleMetrics("ONLINE", 9);
    expect(m.tps).toBeLessThanOrEqual(20);
    expect(m.cpu).toBeGreaterThan(0);
    expect(sampleMetrics("CRASHED", 3)).toEqual({ cpu: 0, ramMb: 0, tps: 0, players: 0 });
  });
  it("console commands", () => {
    const m = sampleMetrics("ONLINE", 0);
    expect(runDemoCommand("/help", "CRASHED", m).lines.length).toBeGreaterThan(3);
    expect(runDemoCommand("/list", "ONLINE", m).lines[0]).toMatch(/Steve/);
    expect(runDemoCommand("tps", "ONLINE", m).lines[0]).toMatch(/TPS/);
    expect(runDemoCommand("/say hi all", "ONLINE", m).lines).toEqual(["[Server] hi all"]);
    expect(runDemoCommand("/say", "ONLINE", m).lines[0]).toMatch(/Usage/);
    expect(runDemoCommand("/op me", "ONLINE", m).unknown).toBe(true);
    expect(runDemoCommand("/list", "CRASHED", m).lines[0]).toMatch(/not running/);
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
    expect(defaultSectionProps("HeroBanner").secondaryHref).toBe("/demo");
    expect(read("src/components/storefront/sections.tsx")).toContain('p.secondaryHref || "/demo"');
    expect(read("src/app/(store)/layout.tsx")).toMatch(/href="\/demo"/);
  });
});
