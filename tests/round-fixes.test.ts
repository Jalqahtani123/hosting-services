import { describe, expect, it } from "vitest";
import { customerErrorMessage, scrubInternalMessage, isInternalMessage } from "@/lib/customer-safe";
import { guardServerProperties } from "@/lib/port-lock";
import { parseProperties } from "@/lib/properties";
import { checkPackUrl, directPackUrl, packProperties, readResourcePack, promptToProperty, promptFromProperty, CLEARED_PACK } from "@/lib/resource-pack";
import { planLines } from "@/lib/plan-summary";

describe("customer error messages", () => {
  it("rewrites filesystem errors without host paths", () => {
    const err = Object.assign(new Error("ENOENT: no such file or directory, open '/tmp/x/servers/abc/nope.txt'"), { code: "ENOENT" });
    const msg = customerErrorMessage(err);
    expect(msg).toBe("That file or folder was not found.");
    expect(msg).not.toMatch(/\/tmp|ENOENT/);
  });
  it("hides ORM text on write conflicts", () => {
    const err = new Error("Invalid `prisma.user.updateMany()` invocation: Transaction failed due to a write conflict or a deadlock");
    const msg = customerErrorMessage(err);
    expect(msg).toMatch(/try again/);
    expect(msg).not.toMatch(/prisma/i);
  });
  it("scrubs host paths but keeps customer-visible ones", () => {
    expect(isInternalMessage("failed at /home/ubuntu/data/servers/x")).toBe(true);
    expect(scrubInternalMessage("failed at /home/ubuntu/data/servers/x")).not.toMatch(/ubuntu/);
    expect(isInternalMessage("Could not read /plugins/foo.jar")).toBe(false);
    expect(customerErrorMessage(new Error("Name is too short"))).toBe("Name is too short");
  });
});

describe("server.properties guard", () => {
  const server = { software: "PAPER" as never, provisioner: "DOCKER", port: 25600, maxPlayers: 80 };
  it("puts the port back and caps max-players", () => {
    const out = parseProperties(guardServerProperties("server-port=25999\nmax-players=500\nmotd=hi\n", server));
    expect(out["server-port"]).toBe("25565");
    expect(out["max-players"]).toBe("80");
    expect(out.motd).toBe("hi");
  });
  it("leaves lower player counts alone", () => {
    expect(parseProperties(guardServerProperties("max-players=10\n", server))["max-players"]).toBe("10");
  });
});

describe("resource pack helpers", () => {
  it("accepts https only and rewrites share links", () => {
    expect(checkPackUrl("http://example.com/p.zip").ok).toBe(false);
    expect(checkPackUrl("https://user:pw@example.com/p.zip").ok).toBe(false);
    expect(checkPackUrl("https://example.com/p.zip").ok).toBe(true);
    expect(directPackUrl("https://www.dropbox.com/s/abc/p.zip?dl=0")).toContain("dl=1");
    expect(directPackUrl("https://github.com/o/r/blob/main/p.zip")).toContain("raw");
  });
  it("round-trips properties and clears", () => {
    const state = { url: "https://example.com/p.zip", sha1: "a".repeat(40), required: true, prompt: "Hello §aworld" };
    expect(readResourcePack(packProperties(state))).toEqual(state);
    expect(promptFromProperty(promptToProperty("Hi"))).toBe("Hi");
    expect(CLEARED_PACK["resource-pack"]).toBe("");
  });
});

describe("plan summary", () => {
  it("lists RAM, vCPU and disk with usage hints", () => {
    const lines = planLines({ ramGb: 4, cpuCores: 2, storageGb: 20, maxPlayers: 40, backupSlots: 3, databases: 1 }, 1);
    const keys = lines.map((l) => l.key);
    expect(keys).toEqual(expect.arrayContaining(["ram", "cpu", "disk", "players", "backups"]));
    expect(lines.find((l) => l.key === "ram")!.value).toMatch(/4/);
    expect(lines.find((l) => l.key === "backups")!.value).toMatch(/1/);
  });
});

import { dedupePackages } from "@/lib/packages";
import { ownerPortConflict } from "@/lib/ports";

describe("second-round fixes", () => {
  it("keeps plans that differ in specs, drops exact duplicates", () => {
    const a = { name: "Starter", ramGb: 2, priceMinor: 500, vcpu: 1, maxPlayers: 20, storageGb: 10 };
    expect(dedupePackages([a, { ...a }, { ...a, vcpu: 2 }])).toHaveLength(2);
  });
  it("never allows the panel port, even for staff-owned servers", () => {
    expect(ownerPortConflict(3084, true)).toMatch(/panel/);
    expect(ownerPortConflict(3084, false)).toMatch(/panel/);
    expect(ownerPortConflict(25570, true)).toBeNull();
  });
});

import { stripHeapFlags, jvmFlags } from "@/lib/jvm";
import { cleanBackupName, BACKUP_NAME_MAX } from "@/lib/backups";

describe("third-round fixes", () => {
  it("drops customer heap flags but keeps everything else", () => {
    expect(stripHeapFlags("-Xmx64G -Xms1G -Dfoo=bar -XX:MaxHeapSize=99g -XX:+UseStringDeduplication -xmx1g")).toBe("-Dfoo=bar -XX:+UseStringDeduplication");
    expect(stripHeapFlags(null)).toBe("");
    expect(jvmFlags("NONE", "-Xmx32G -Dx=1")).toEqual(["-Dx=1"]);
  });
  it("caps backup names at 64 characters", () => {
    expect(BACKUP_NAME_MAX).toBe(64);
    expect(cleanBackupName("x".repeat(200))).toHaveLength(64);
    expect(cleanBackupName("  nightly\nbackup  ")).toBe("nightly backup");
    expect(cleanBackupName(undefined)).toBe("");
  });
});

import { existsSync, readFileSync } from "node:fs";
const src = (f: string) => readFileSync(f, "utf8");

describe("order flow consolidation", () => {
  it("/dashboard/deploy is a config-level redirect to /configure and has no page of its own", () => {
    expect(src("next.config.ts")).toMatch(/source: "\/dashboard\/deploy", destination: "\/configure"/);
    expect(existsSync("src/app/dashboard/(main)/deploy/page.tsx")).toBe(false);
  });
  it("nav, command palette and dashboard CTA point at /configure", () => {
    for (const f of ["src/app/dashboard/(main)/layout.tsx", "src/lib/command-search.ts", "src/components/dashboard/dashboard-board.tsx"]) expect(src(f)).not.toContain('"/dashboard/deploy"');
  });
  it("the builder summary hides rows the limits card already lists, and there is one preset picker", () => {
    expect(src("src/components/order/ram-picker.tsx")).toContain("{!limits && (");
    const wizard = src("src/components/order/order-wizard.tsx");
    expect(wizard).not.toContain("<WorkloadChips");
    expect((wizard.match(/tr\("cfg\.preset"\)/g) ?? []).length).toBe(1);
  });
});

import { quickActions } from "@/lib/dash-card";
import { unitFor } from "@/components/order/ram-picker";
describe("tester fixes", () => {
  it("external servers get no Start or Restart", () => {
    expect(quickActions("RUNNING", "ACTIVE", true)).toEqual({ start: false, restart: false, console: true });
    expect(quickActions("RUNNING", "ACTIVE")).toEqual({ start: false, restart: true, console: true });
  });
  it("units lose their plural s at exactly one", () => {
    expect(unitFor(1, "databases")).toBe("database");
    expect(unitFor(2, "databases")).toBe("databases");
    expect(unitFor(1, "GB")).toBe("GB");
    expect(unitFor(1, "cores")).toBe("core");
  });
  it("no customer-facing message names backend products", () => {
    expect(readFileSync("src/lib/provisioner/external.ts", "utf8")).not.toMatch(/Pterodactyl ID|Docker container/);
  });
});

import { themeVars, themeColor } from "@/lib/theme";
describe("theme colours", () => {
  it("leaves untouched legacy defaults to the design tokens, keeps admin choices", () => {
    expect(themeVars("#22c55e", "#6366f1")).toEqual({});
    expect(themeVars("#22C55E", "#6366F1")).toEqual({});
    expect(themeVars("#ff0000", "#6366f1")).toEqual({ "--brand": "#ff0000" });
    expect(themeVars("#22c55e", "#00ff00")).toEqual({ "--accent": "#00ff00" });
    expect(themeColor("#22c55e")).toBe("#10b981");
    expect(themeColor("#ff0000")).toBe("#ff0000");
  });
});

import { localizeSections } from "@/lib/i18n-dict";
describe("review round 2", () => {
  it("the PWA manifest and the viewport share one theme colour rule", () => {
    expect(readFileSync("src/app/manifest.ts", "utf8")).toContain("themeColor(s.primaryColor)");
    expect(readFileSync("src/app/layout.tsx", "utf8")).toContain("themeColor(s.primaryColor)");
  });
  it("the oldest default hero label still gets its Arabic text", () => {
    const hero = { id: "h", type: "HeroBanner", visible: true, props: { ctaText: "Build your server", ctaHref: "/configure" } as Record<string, unknown> };
    const [out] = localizeSections([hero], {}, "ar");
    expect(out.props.ctaText).toBe("اصنع سيرفرك");
    expect(out.props.ctaHref).toBe("/configure");
  });
});
