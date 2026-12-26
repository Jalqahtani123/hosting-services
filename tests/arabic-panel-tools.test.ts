import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { DICT, translate } from "@/lib/i18n-dict";
import { APP_PANEL_TOOLS_DICT } from "@/lib/i18n-app-panel-tools";
import { localizeMessage } from "@/lib/error-i18n";
import { analyzeLag, type LagInput } from "@/lib/lag";
import { describeCron } from "@/lib/schedule-builder";
import { checkJava, JAVA_INFO, JAVA_VERSIONS } from "@/lib/java";
import { JVM_PRESETS } from "@/lib/jvm";
import { COLOR_CODES, FORMAT_CODES } from "@/lib/motd";
import { EDITABLE_PROPERTIES, PROPERTY_HELP } from "@/lib/properties";
import { PROXY_BACKEND_WARNING, PROXY_NETWORK_NOTE, PROXY_SECRET_NOTE, bungeeBackendSteps, velocityBackendSteps } from "@/lib/proxy-config";
import { formatUpdated } from "@/lib/addon-catalog";
import { SOFTWARE_INFO } from "@/lib/minecraft";
import { describeVersionChange } from "@/lib/version-catalog-core";

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
const ARABIC = /[\u0600-\u06FF]/;

/** Every file whose copy now goes through t() (the tools that used to sit behind <EnglishOnly>). */
const TRANSLATED_FILES = [
  "src/components/panel/schedule-builder.tsx", "src/components/panel/activity-feed.tsx", "src/components/panel/inventory-editor.tsx", "src/components/panel/world-manager.tsx",
  "src/components/panel/resource-pack.tsx", "src/components/panel/java-runtime.tsx", "src/components/panel/bedrock.tsx", "src/components/server/subusers-panel.tsx",
  "src/components/panel/player-manager.tsx", "src/components/panel/lag-profiler.tsx", "src/components/panel/files-extras.tsx", "src/components/server/properties-raw.tsx",
  "src/components/panel/motd-studio.tsx", "src/components/panel/coords-card.tsx", "src/components/panel/proxy-setup.tsx", "src/components/panel/versions.tsx",
  "src/components/panel/server-icon.tsx", "src/components/panel/smart-restart-card.tsx", "src/components/panel/player-lookup-card.tsx", "src/components/panel/mc-tools.tsx",
  "src/components/panel/domain-card.tsx", "src/components/panel/upgrade-wizard.tsx", "src/components/panel/motd-preview.tsx", "src/components/panel/icon-cropper.tsx", "src/components/panel/gamerules-card.tsx", "src/components/server/billing-panel.tsx", "src/components/server/properties-editor.tsx",
];
/** Text that is deliberately Latin: code, product names, example values. */
const LATIN_OK = new Set(["UUID", "ReturnType", "https://example.com/my-pack.zip", "-Dfile.encoding=UTF-8", "friend@example.com", "https://cdn.modrinth.com/…/plugin.jar", "server.properties", "PvP", "myserver", "0 5 * * *", "0"]);

function stripComments(src: string) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");
}

describe("Arabic panel tools: no hardcoded English left in the translated components", () => {
  it("has no English JSX text or English placeholder / title / aria-label / alt / label attributes", () => {
    const left: string[] = [];
    for (const f of TRANSLATED_FILES) {
      const src = stripComments(read(f));
      // JSX text between tags, starting with a capital letter and made of words (a lone short word is usually code)
      for (const m of src.matchAll(/>\s*([A-Za-z][^<>{}=;]*?)\s*</g)) {
        const t = m[1];
        if (/[A-Za-z]{3}/.test(t) && /^[A-Z]/.test(t) && (t.includes(" ") || t.length > 3) && !LATIN_OK.has(t)) left.push(`${f}: text "${t}"`);
      }
      // text that follows an expression: {x} Save schedule
      for (const m of src.matchAll(/[>}]\s*([A-Z][A-Za-z'’&.,:;!?()/ -]*[a-z]{2}[A-Za-z'’&.,:;!?()/ -]*)\s*[<{]/g)) {
        const t = m[1].trim();
        if (t.includes(" ") && !/=>|\?|&&|\|\|/.test(t) && !LATIN_OK.has(t)) left.push(`${f}: text "${t}"`);
      }
      for (const m of src.matchAll(/\b(?:placeholder|title|aria-label|alt|label)="([^"{}]*)"/g)) {
        if (/[A-Za-z]{3}/.test(m[1]) && !LATIN_OK.has(m[1])) left.push(`${f}: attribute "${m[1]}"`);
      }
      // toast / confirm / prompt copy passed as a string literal
      for (const m of src.matchAll(/toast\(\s*"[a-z]+",\s*"([^"]+)"/g)) left.push(`${f}: toast "${m[1]}"`);
      for (const m of src.matchAll(/\b(?:title|confirmLabel|body|label|success):\s*"([A-Z][^"]*)"/g)) left.push(`${f}: dialog "${m[1]}"`);
    }
    expect(left).toEqual([]);
  });
  it("does not use physical left / right Tailwind classes that break RTL in the new copy-bearing components", () => {
    for (const f of TRANSLATED_FILES.filter((x) => !x.includes("inventory-editor") && !x.includes("motd-studio"))) {
      const bad = [...stripComments(read(f)).matchAll(/className="[^"]*\b(?:ml|mr|pl|pr|left|right|text-left|text-right)-[\w[\]./-]+/g)].map((m) => m[0].slice(0, 90));
      expect(bad, f).toEqual([]);
    }
  });
});

describe("Arabic panel tools: dictionary", () => {
  const T = APP_PANEL_TOOLS_DICT;
  it("is spread into DICT and every key is in the panel.tools / err.tools / msg.tools namespaces", () => {
    expect(Object.keys(T).length).toBeGreaterThan(500);
    for (const [k, e] of Object.entries(T)) {
      expect(DICT[k], k).toEqual(e);
      expect(/^(panel\.tools\.|err\.tools\.|msg\.tools\.)/.test(k), k).toBe(true);
    }
  });
  it("every static t('panel.tools.…') call in the translated files exists", () => {
    const missing: string[] = [];
    for (const f of TRANSLATED_FILES) for (const m of read(f).matchAll(/\b(?:t|tr|rich)\(\s*"(panel\.tools\.[\w.-]+)"/g)) if (!DICT[m[1]]) missing.push(`${f}: ${m[1]}`);
    expect(missing).toEqual([]);
  });
  it("the English text of every err./msg. key is unique across the whole dictionary (localizeMessage maps by exact English)", () => {
    const seen = new Map<string, string>();
    const dup: string[] = [];
    for (const [k, e] of Object.entries(DICT)) {
      if (!/^(err|msg)\./.test(k)) continue;
      const prev = seen.get(e.en);
      if (prev && prev !== k && (k in T || prev in T)) dup.push(`${prev} / ${k}: ${e.en}`);
      seen.set(e.en, k);
    }
    expect(dup).toEqual([]);
  });
  it("the English side still matches the strings the libraries produce", () => {
    for (const [k, v] of Object.entries(PROPERTY_HELP)) expect(DICT[`panel.tools.prop.${k}.h`].en, k).toBe(v);
    for (const f of EDITABLE_PROPERTIES) {
      expect(DICT[`panel.tools.prop.${f.key}.l`].en, f.key).toBe(f.label);
      if (f.type === "select") for (const o of f.options) expect(DICT[`panel.tools.prop.opt.${o}`].en, o).toBe(o);
    }
    for (const v of JAVA_VERSIONS) expect(DICT[`panel.tools.java.info.${v}`].en).toBe(JAVA_INFO[v]);
    for (const p of JVM_PRESETS) {
      expect(DICT[`panel.tools.java.preset.${p.value}`].en).toBe(p.label);
      expect(DICT[`panel.tools.java.preset.${p.value}.d`].en).toBe(p.description);
    }
    for (const c of COLOR_CODES) expect(DICT[`panel.tools.motd.color.${c.code}`].en).toBe(c.name);
    for (const c of FORMAT_CODES) expect(DICT[`panel.tools.motd.fmt.${c.code}`].en).toBe(c.name);
    for (const [sw, info] of Object.entries(SOFTWARE_INFO)) expect(DICT[`panel.tools.ver.sw.${sw}.d`].en, sw).toBe(info.description);
    expect(DICT["panel.tools.proxy.warn"].en).toBe(PROXY_BACKEND_WARNING);
    expect(DICT["panel.tools.proxy.net"].en).toBe(PROXY_NETWORK_NOTE);
    expect(DICT["panel.tools.proxy.secretNote"].en).toContain(PROXY_SECRET_NOTE);
    velocityBackendSteps().forEach((s, i) => expect(DICT[`panel.tools.proxy.v${i + 1}`].en).toBe(s));
    bungeeBackendSteps().forEach((s, i) => expect(DICT[`panel.tools.proxy.b${i + 1}`].en).toBe(s));
  });
});

describe("Arabic panel tools: structured library output renders in both languages", () => {
  const base: LagInput = { tpsAvg: 20, tpsMin: 19.8, ramPct: 50, cpuPct: 40, cpuCores: 2, ramGb: 4, viewDistance: 10, simulationDistance: 8, maxPlayers: 20, players: 3, plugins: 5, software: "PAPER", jvmPreset: "AIKAR", crashes24h: 0, oom24h: 0, worldMb: 500 };
  const cases: LagInput[] = [
    base,
    { ...base, tpsAvg: null, tpsMin: null, ramPct: null, cpuPct: null },
    { ...base, tpsAvg: 18, tpsMin: 12, ramPct: 80 },
    { ...base, tpsAvg: 10, ramPct: 95, cpuPct: 400, viewDistance: 16, simulationDistance: 12, maxPlayers: 100, plugins: 50, software: "VANILLA", jvmPreset: "NONE", oom24h: 2, worldMb: 20000 },
    { ...base, players: 0, ramPct: 80, crashes24h: 3 },
  ];
  it("every lag finding (and verdict) has an English and an Arabic translation that reproduces the English text", () => {
    const keys = new Set<string>();
    for (const input of cases) {
      const r = analyzeLag(input);
      expect(DICT[`panel.tools.lag.verdict.${r.verdictKey}`].en).toBe(r.verdict);
      for (const f of r.findings) {
        keys.add(f.key);
        expect(translate("en", `panel.tools.lag.${f.key}.t`, f.vars), f.key).toBe(f.title);
        expect(translate("en", `panel.tools.lag.${f.key}.d`, f.vars), f.key).toBe(f.detail);
        if (f.fix) expect(translate("en", `panel.tools.lag.${f.key}.f`, f.vars), f.key).toBe(f.fix);
        expect(ARABIC.test(translate("ar", `panel.tools.lag.${f.key}.t`, f.vars)), f.key).toBe(true);
        expect(translate("ar", `panel.tools.lag.${f.key}.t`, f.vars)).not.toContain("{");
      }
    }
    expect(keys.size).toBeGreaterThanOrEqual(17);
  });
  it("Java checks translate through code + vars", () => {
    for (const [java, mc, sw] of [[8, "1.21.4", undefined], [21, "1.21.4", undefined], [25, "1.21.4", undefined], [21, "1.8.9", undefined], [17, "1.21.4", "VELOCITY"], [8, "3.4.0", "VELOCITY"]] as const) {
      const c = checkJava(java, mc, sw);
      expect(translate("en", `panel.tools.java.chk.${c.code}`, c.vars), `${java} ${mc}`).toBe(c.message);
      expect(ARABIC.test(translate("ar", `panel.tools.java.chk.${c.code}`, c.vars))).toBe(true);
    }
  });
  it("version change warnings translate through code + vars", () => {
    for (const [from, to, sw] of [["1.21.4", "1.20.4", "PAPER"], ["1.20.4", "1.21.4", "PAPER"], ["3.3.0", "3.4.0", "VELOCITY"]] as const) {
      const c = describeVersionChange(from, to, sw);
      expect(c.code, `${from} ${to}`).toBeTruthy();
      expect(translate("en", `panel.tools.ver.change.${c.code}`, c.vars)).toBe(c.message);
      expect(ARABIC.test(translate("ar", `panel.tools.ver.change.${c.code}`, c.vars))).toBe(true);
    }
    expect(describeVersionChange("1.21.1", "1.21.4").code).toBeUndefined();
  });
  it("describeCron keeps its English output and has an Arabic form", () => {
    expect(describeCron("0 * * * *")).toBe("Every hour, on the hour");
    expect(describeCron("15 * * * *")).toBe("Every hour at :15");
    expect(describeCron("0 */6 * * *")).toBe("Every 6 hours");
    expect(describeCron("0 5 * * *")).toBe("Every day at 05:00 (Qatar)");
    expect(describeCron("30 4 * * 1,5")).toBe("Mon, Fri at 04:30 (Qatar)");
    for (const c of ["0 * * * *", "15 * * * *", "0 */6 * * *", "0 5 * * *", "30 4 * * 1,5"]) {
      const ar = describeCron(c, "ar");
      expect(ARABIC.test(ar), c).toBe(true);
      expect(ar).not.toContain("{");
    }
  });
  it("activity labels, schedule actions, days and perms are all keyed", () => {
    const src = read("src/components/panel/activity-feed.tsx");
    const ids = [...src.slice(src.indexOf("new Set(["), src.indexOf("]);")).matchAll(/"([a-z_.]+)"/g)].map((m) => m[1]);
    expect(ids.length).toBeGreaterThanOrEqual(30);
    for (const id of ids) expect(DICT[`panel.tools.activity.a.${id}`], id).toBeTruthy();
    for (const a of ["RESTART", "BACKUP", "SAVE", "COMMAND", "START", "STOP"]) {
      expect(DICT[`panel.tools.sched.act.${a}`], a).toBeTruthy();
      expect(DICT[`panel.tools.sched.act.${a}.hint`], a).toBeTruthy();
    }
    for (let d = 0; d < 7; d++) expect(DICT[`panel.tools.day.${d}`]).toBeTruthy();
    for (const p of ["canConsole", "canFiles", "canPower", "canBackups", "canSettings"]) expect(DICT[`panel.tools.sub.perm.${p}`], p).toBeTruthy();
    for (const k of ["helmet", "chestplate", "leggings", "boots", "offhand"]) expect(DICT[`panel.tools.inv.${k}`], k).toBeTruthy();
    for (const c of ["toNether", "toOverworld"]) expect(DICT[`panel.tools.coords.${c}`], c).toBeTruthy();
  });
});

describe("Arabic panel tools: action messages are localized by exact English text", () => {
  const ar = (s: string) => localizeMessage("ar", s);
  it("maps fixed server strings", () => {
    for (const s of [
      "Start the server first", "Maximum of 20 schedules per server", "Schedule not found", "Pick at least one day", "Time must look like 05:00",
      "World reset, a fresh world is generating now", "MOTD saved, restart the server to show it in the server list", "Bedrock support installed, restart the server to apply",
      "Resource pack saved, restart the server so players get it when they join", "Resource pack removed, restart the server to apply", "Enabled, restart to load it",
      "Inventory updated", "Backup restored", "Profiling for 30 seconds, the report link appears in the console", "New SFTP password created, copy it now, it won't be shown again",
      "Domain updated. DNS is live", "Already taken.", "Use only lowercase letters, numbers and dashes.", "That subdomain is reserved.", "Nothing changed", "Renew the server first.",
      "Plan changed, restart to apply.", "Removed from the public directory", "Server software reinstalled, your files were kept. Press Start when ready.",
      "Invite saved, access activates when they register with this email", "You do not have permission to view the activity log", "The server is offline, nobody to kick",
      "Only the server owner can view the forwarding secret.", "A restart countdown is already running for this server", "That image is too large or empty",
    ]) {
      expect(ar(s), s).not.toBe(s);
      expect(ARABIC.test(ar(s)), s).toBe(true);
    }
  });
  it("maps messages with a name, number or amount inside", () => {
    expect(ar("Java 21 selected, restart the server to switch")).toContain("21");
    expect(ARABIC.test(ar("Java (automatic) selected, restart the server to switch"))).toBe(true);
    expect(ar("Inventory updated, Steve was kicked so the change sticks")).toContain("Steve");
    expect(ar("Restarting in 30 seconds, players are being warned in game")).toContain("30");
    expect(ar("Imported pack.zip and extracted it")).toContain("pack.zip");
    expect(ARABIC.test(ar("Imported plugin.jar"))).toBe(true);
    for (const s of ["Steve kicked", "Steve banned", "Steve unbanned", "Steve is now an operator", "Steve is no longer an operator", "Steve added to the whitelist", "Steve removed from the whitelist"]) {
      expect(ar(s), s).toContain("Steve");
      expect(ARABIC.test(ar(s)), s).toBe(true);
    }
    const offline = ar("Steve banned (saved, applies when the server starts)");
    expect(offline).toContain("Steve");
    expect(offline).not.toContain("saved");
    expect(ar("Use 3–30 characters.")).toContain("30");
    expect(ar("Choose between 2 and 16 GB RAM.")).toContain("16");
    expect(ar("Only 4 GB more RAM is free on this host right now.")).toContain("4");
    expect(ar("Upgraded, 50 QAR charged. Restart to apply.")).toContain("50 QAR");
    expect(ar("Changed, 20 QAR credited back. Restart to apply.")).toContain("20 QAR");
    expect(ar("Your wallet needs 30 QAR for this change, top up first.")).toContain("30 QAR");
    expect(ar("This change costs 90 QAR, above the 50 QAR limit.")).toContain("50 QAR");
    expect(ar("Template “Base” saved (hidden until you activate it in Preset builder)")).toContain("Base");
    expect(ar("All files deleted. A backup (“Pre-wipe”) was saved first.")).toContain("Pre-wipe");
    for (const w of ["3 hours", "1 hour", "12 minutes", "1 minute"]) {
      const out = ar(`You can change the domain 3 times per 24 hours. Try again in ${w}.`);
      expect(ARABIC.test(out), w).toBe(true);
      expect(out).not.toContain("{");
    }
  });
  it("leaves English untouched and unknown text unguessed", () => {
    expect(localizeMessage("en", "Start the server first")).toBe("Start the server first");
    expect(ar("Something nobody translated")).toBe("Something nobody translated");
  });
});

describe("Arabic panel tools: review fixes", () => {
  const ar = (s: string) => localizeMessage("ar", s);
  it("the schedule badge keeps its short English code and has short Arabic labels", () => {
    for (const c of ["RESTART", "BACKUP", "SAVE", "COMMAND", "START", "STOP"]) {
      expect(DICT[`panel.tools.sched.badge.${c}`].en, c).toBe(c);
      expect(DICT[`panel.tools.sched.badge.${c}`].ar.length, c).toBeLessThan(16);
    }
    expect(read("src/components/panel/schedule-builder.tsx")).toContain("panel.tools.sched.badge.");
  });
  it("hour and minute counts agree in Arabic (cron every N hours, rename wait)", () => {
    const every = (n: number) => describeCron(`0 */${n} * * *`, "ar");
    expect(every(2)).toBe("كل ساعتين");
    expect(every(3)).toBe("كل 3 ساعات");
    expect(every(8)).toBe("كل 8 ساعات");
    expect(every(12)).toBe("كل 12 ساعة");
    expect(describeCron("0 */6 * * *")).toBe("Every 6 hours");
    const wait = (w: string) => ar(`You can change the domain 3 times per 24 hours. Try again in ${w}.`);
    expect(wait("1 hour")).toContain("ساعة واحدة");
    expect(wait("2 hours")).toContain("ساعتين");
    expect(wait("3 hours")).toContain("3 ساعات");
    expect(wait("12 hours")).toContain("12 ساعة");
    expect(wait("1 minute")).toContain("دقيقة واحدة");
    expect(wait("5 minutes")).toContain("5 دقائق");
    expect(wait("45 minutes")).toContain("45 دقيقة");
  });
  it("count words in lag findings and restart marks are number-neutral", () => {
    expect(DICT["panel.tools.lag.oom.t"].ar).toContain("×{n}");
    expect(DICT["panel.tools.lag.crashes.t"].ar).toContain("×{n}");
    expect(DICT["panel.tools.sr.marks"].ar).not.toMatch(/\{marks\} ثانية/);
  });
  it("upload API errors, scheduler results and the seed are localized / isolated", () => {
    for (const s of ["Upload a .zip file", "Confirm the restore before replacing the world", "No files received", "Your session expired, sign in again and retry", "Upload failed (HTTP 502)", "Upload at most 5000 files at once", "This upload exceeds the 250 MB limit"]) expect(ARABIC.test(ar(s)), s).toBe(true);
    const sb = read("src/components/panel/schedule-builder.tsx");
    expect(sb).toContain("lastResultText");
    expect(read("src/components/panel/world-manager.tsx")).toMatch(/<bdi key="s" dir="ltr">/);
    expect(read("src/components/panel/world-manager.tsx")).toContain("localizeMessage(lang, raw)");
    expect(read("src/components/panel/resource-pack.tsx")).toContain("localizeMessage(lang, up.error)");
  });
  it("customer-facing copy never names the provisioner (egg, Docker, Pterodactyl, Wings, Crafty, allocation)", () => {
    const bad = /\b(egg|docker|pterodactyl|wings|crafty|allocation|remote panel)\b/i;
    for (const [k, e] of Object.entries(APP_PANEL_TOOLS_DICT)) {
      expect(e.en, k).not.toMatch(bad);
      expect(e.ar, k).not.toMatch(bad);
    }
    expect(PROXY_NETWORK_NOTE).not.toMatch(bad);
  });
  it("Arabic wording fixes: hardcore keeps the ban meaning, rename reads naturally", () => {
    expect(DICT["panel.tools.prop.hardcore.h"].ar).toContain("يُحظر");
    expect(DICT["panel.tools.activity.a.file.rename"].ar).toBe("نقل / إعادة تسمية");
  });
  it("the Versions tab hands its language to the version picker, and add-on dates follow the locale", () => {
    const v = read("src/components/panel/versions.tsx");
    expect(v).toContain("const { t, lang } = useT()");
    expect([...v.matchAll(/<VersionPicker [^>]*\blang=\{lang\}/g)]).toHaveLength(2);
    expect(formatUpdated("2025-03-09T10:00:00Z")).toBe("Mar 9, 2025");
    expect(formatUpdated("2025-03-09T10:00:00Z", "ar")).toBe("9 مارس 2025");
    const cards = read("src/components/panel/addon-cards.tsx");
    expect(cards.match(/formatUpdated\(project\.updated, lang\)/g)).toHaveLength(2);
  });
  it("the domain card isolates the LTR name only in Arabic", () => {
    const src = read("src/components/panel/domain-card.tsx");
    expect(src).toContain('lang === "ar"');
    expect(src).not.toContain("subdomainsComingSoon");
  });
});

describe("Arabic panel tools: gate and wiring", () => {
  it("server-panel renders no tool behind <EnglishOnly> any more", () => {
    const src = read("src/components/panel/server-panel.tsx");
    expect(src).not.toContain("EnglishOnly");
    for (const id of ["versions", "proxy", "world", "motd", "players", "icon", "resourcepack", "bedrock", "mctools", "java", "schedules", "profiler", "activity", "users"]) expect(src, id).toContain(`tool === "${id}"`);
  });
  it("the Files upload extras, Domain card and Upgrade wizard are not wrapped either", () => {
    expect(read("src/components/panel/server-panel.tsx")).toMatch(/<FilesExtras /);
    const bill = read("src/components/server/billing-panel.tsx");
    expect(bill).not.toContain("EnglishOnly");
    expect(bill).toContain("<DomainCard ");
    expect(bill).toContain("<UpgradeWizard ");
  });
  it("walks every component folder once so a new English-only wrapper cannot hide", () => {
    const walk = (d: string): string[] => readdirSync(join(process.cwd(), d)).flatMap((n) => { const p = `${d}/${n}`; return statSync(join(process.cwd(), p)).isDirectory() ? walk(p) : /\.tsx$/.test(n) ? [p] : []; });
    expect(walk("src/components").filter((f) => f !== "src/components/english-only.tsx" && read(f).includes("<EnglishOnly"))).toEqual([]);
  });
});
