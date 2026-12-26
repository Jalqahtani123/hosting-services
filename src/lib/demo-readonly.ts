/**
 * Fixture for the demo tabs that only browse: what each real tool would show for the demo server. Plain data, no clock,
 * no random source. A `Cell` that is a string is shown as is (names, numbers, dates, hosts); `{ k }` is an i18n key.
 * Hosts use the demo domain, addresses would use RFC 5737 ranges (203.0.113.x); no secret or real-looking credential.
 */
import type { DemoTabId } from "./demo-sim";

export type Cell = string | { k: string; vars?: Record<string, string | number> };

export type FormField =
  | { id: string; label: string; type: "toggle"; value: boolean; /** clicking only shows the sandbox notice */ locked?: boolean }
  | { id: string; label: string; type: "select"; value: string; options: { value: string; label: string }[] };

export type RoSection =
  | { kind: "kv"; title?: string; rows: { label: string; value: Cell }[] }
  | { kind: "table"; title: string; head: string[]; rows: Cell[][]; /** one list of action label keys per row */ rowActions?: string[][] }
  | { kind: "form"; title: string; fields: FormField[]; /** the form keeps its values in memory only */ memory?: boolean }
  | { kind: "code"; title: string; value: string }
  | { kind: "icon"; title: string };

export type RoTab = { sections: RoSection[]; /** buttons that only explain that the demo is a sandbox */ actions?: string[] };

/** The demo server runs the "Pro" starter plan of DEMO_PLANS (src/lib/demo-mode.ts): 4 GB, 2 vCPU, 25 GB, 40 players, 60 QAR a month. A test keeps this in step. */
export const BILLING_PLAN = { label: "Pro 4 GB", price: "60 QAR" } as const;

const k = (key: string, vars?: Record<string, string | number>): Cell => ({ k: key, vars });
const r = (s: string) => `demo.ro.${s}`;

export const READONLY_TABS: Partial<Record<DemoTabId, RoTab>> = {
  versions: {
    sections: [
      { kind: "kv", title: r("sec.current"), rows: [{ label: r("k.software"), value: "Paper" }, { label: r("k.mcversion"), value: "1.21.4" }, { label: r("k.build"), value: "#232" }] },
      {
        kind: "table",
        title: r("sec.available"),
        head: [r("col.version"), r("col.status"), r("col.actions")],
        rows: [["1.21.4", k(r("current"))], ["1.21.3", k(r("available"))], ["1.21.1", k(r("available"))], ["1.20.6", k(r("available"))]],
        rowActions: [[], [r("act.switch")], [r("act.switch")], [r("act.switch")]],
      },
    ],
  },
  world: {
    sections: [
      {
        kind: "kv",
        title: r("sec.world"),
        rows: [
          { label: r("k.worldName"), value: "world" },
          { label: r("k.worldSize"), value: "412 MB" },
          { label: r("k.seed"), value: "-4172144997902289642" },
          { label: r("k.worldType"), value: k(r("val.worldType")) },
          { label: r("k.spawn"), value: "0, 64, 0" },
        ],
      },
    ],
    actions: [r("act.downloadWorld"), r("act.upload"), r("act.reset")],
  },
  properties: {
    sections: [
      {
        kind: "form",
        title: r("sec.props"),
        memory: true,
        fields: [
          { id: "pvp", label: r("prop.pvp"), type: "toggle", value: true },
          { id: "flight", label: r("prop.flight"), type: "toggle", value: false },
          { id: "whitelist", label: r("prop.whitelist"), type: "toggle", value: false },
          { id: "online", label: r("prop.online"), type: "toggle", value: true },
          { id: "cmdblock", label: r("prop.cmdblock"), type: "toggle", value: false },
          { id: "difficulty", label: r("prop.difficulty"), type: "select", value: "normal", options: ["peaceful", "easy", "normal", "hard"].map((v) => ({ value: v, label: r(`opt.${v}`) })) },
          { id: "gamemode", label: r("prop.gamemode"), type: "select", value: "survival", options: ["survival", "creative", "adventure"].map((v) => ({ value: v, label: r(`opt.${v}`) })) },
        ],
      },
    ],
    actions: [r("act.save")],
  },
  players: {
    sections: [
      { kind: "kv", rows: [{ label: r("k.online"), value: "4 / 40" }, { label: r("k.whitelist"), value: k(r("off")) }] },
      {
        kind: "table",
        title: r("sec.players"),
        head: [r("col.player"), r("col.role"), r("col.status"), r("col.actions")],
        rows: [
          ["Steve", k(r("role.player")), k(r("online"))],
          ["Alex", k(r("role.op")), k(r("online"))],
          ["Notch", k(r("role.player")), k(r("online"))],
          ["Dream_PvP", k(r("role.player")), k(r("online"))],
          ["Herobrine", k(r("role.player")), k(r("banned"))],
        ],
        rowActions: [[r("act.kick"), r("act.ban")], [r("act.kick"), r("act.ban")], [r("act.kick"), r("act.ban")], [r("act.kick"), r("act.ban")], [r("act.unban")]],
      },
    ],
  },
  icon: {
    sections: [
      { kind: "icon", title: r("sec.icon") },
      { kind: "kv", rows: [{ label: r("k.iconFile"), value: k(r("val.noIcon")) }, { label: r("k.iconFormat"), value: "PNG 64x64" }] },
    ],
    actions: [r("act.uploadIcon"), r("act.remove")],
  },
  bedrock: {
    sections: [
      { kind: "form", title: r("sec.bedrock"), fields: [{ id: "bedrock", label: r("bedrock.enable"), type: "toggle", value: false, locked: true }] },
      { kind: "kv", rows: [{ label: r("k.geyser"), value: k(r("val.geyserOff")) }, { label: r("k.udp"), value: "19160" }] },
    ],
  },
  backups: {
    sections: [
      { kind: "kv", rows: [{ label: r("k.slots"), value: "2 / 5" }] },
      {
        kind: "table",
        title: r("sec.backups"),
        head: [r("col.name"), r("col.size"), r("col.created"), r("col.actions")],
        rows: [["backup-2025-01-14", "30.7 MB", "2025-01-14 03:00"], ["backup-2025-01-13", "30.0 MB", "2025-01-13 03:00"]],
        rowActions: [[r("act.restore"), r("act.download")], [r("act.restore"), r("act.download")]],
      },
    ],
    actions: [r("act.create")],
  },
  java: {
    sections: [
      { kind: "kv", title: r("sec.java"), rows: [{ label: r("k.javaVersion"), value: "Java 21" }, { label: r("k.memory"), value: "4 GB" }, { label: r("k.preset"), value: "Aikar" }] },
      { kind: "code", title: r("sec.flags"), value: "-Xms4G -Xmx4G -XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:+DisableExplicitGC" },
    ],
    actions: [r("act.apply")],
  },
  resources: {
    sections: [{ kind: "kv", title: r("sec.usage"), rows: [{ label: r("k.cpu"), value: "38%" }, { label: r("k.ram"), value: "2.1 GB / 4 GB" }, { label: r("k.disk"), value: "7.4 GB / 25 GB" }, { label: r("k.tps"), value: "19.9" }] }],
  },
  profiler: {
    sections: [
      { kind: "kv", title: r("sec.report"), rows: [{ label: r("k.tps"), value: "19.9" }, { label: r("k.mspt"), value: "24 ms" }, { label: r("k.chunks"), value: "1,204" }, { label: r("k.entities"), value: "812" }] },
      {
        kind: "table",
        title: r("sec.slow"),
        head: [r("col.task"), r("col.share")],
        rows: [[k(r("slow.chunks")), "38%"], [k(r("slow.essentials")), "12%"], [k(r("slow.entities")), "9%"]],
      },
    ],
    actions: [r("act.start")],
  },
  schedules: {
    sections: [
      {
        kind: "table",
        title: r("sec.schedules"),
        head: [r("col.task"), r("col.when"), r("col.status")],
        rows: [
          [k(r("sch.restart")), k(r("sch.daily"), { time: "04:00" }), k(r("enabled"))],
          [k(r("sch.backup")), k(r("sch.daily"), { time: "03:00" }), k(r("enabled"))],
          [k(r("sch.broadcast")), k(r("sch.every"), { n: 30 }), k(r("paused"))],
        ],
      },
    ],
    actions: [r("act.add")],
  },
  users: {
    sections: [
      {
        kind: "table",
        title: r("sec.users"),
        head: [r("col.user"), r("col.role"), r("col.perms")],
        rows: [["Alex", k(r("role.owner")), k(r("all"))], ["Steve", k(r("role.mod")), k(r("perm.console"))], ["Notch", k(r("role.viewer")), k(r("perm.readonly"))]],
      },
    ],
    actions: [r("act.invite")],
  },
  activity: {
    sections: [
      {
        kind: "table",
        title: r("sec.activity"),
        head: [r("col.time"), r("col.who"), r("col.what")],
        rows: [
          ["2025-01-15 08:00", "Alex", k(r("act4"))],
          ["2025-01-14 18:02", "Alex", k(r("act2"))],
          ["2025-01-14 03:00", "Alex", k(r("act1"))],
          ["2025-01-13 16:20", "Steve", k(r("act3"))],
          ["2025-01-12 20:41", "Alex", k(r("act5"))],
        ],
      },
    ],
  },
  billing: {
    sections: [
      {
        kind: "kv",
        title: r("sec.billing"),
        rows: [
          { label: r("k.plan"), value: BILLING_PLAN.label },
          { label: r("k.price"), value: k(r("money"), { amount: BILLING_PLAN.price.replace(" QAR", "") }) },
          { label: r("k.renews"), value: "2025-02-14" },
          { label: r("k.autorenew"), value: k(r("on")) },
          { label: r("k.wallet"), value: k(r("money"), { amount: "125.00" }) },
          { label: r("k.address"), value: "demo-smp.driftpvp.fun" },
        ],
      },
    ],
    actions: [r("act.renew"), r("act.change")],
  },
};
