/**
 * Curated game rule catalogue, command builder and reply parser for the Game rules card (Java servers only).
 * Rules live in the world's level.dat, so only the running server can change them with the `gamerule` command and the
 * only way to read one is to parse the server's own reply in the console log. Everything that can reach a command is
 * whitelisted here: a rule name must be in the catalogue and its value must validate, nothing else is ever sent.
 */
import { isPlayerText } from "./player-text";
import { normalizeSearch } from "./search-normalize";

export type RuleValue = boolean | number;
export type RuleType = { kind: "boolean" } | { kind: "int"; min: number; max: number };
export type RuleGroupId = "world" | "mobs" | "players" | "chat" | "fire" | "misc";
export type Bilingual = { en: string; ar: string };

export type GameRule = {
  /** Legacy camelCase name, also the stable id of the rule. */
  id: string;
  /** snake_case id used by newer Minecraft versions (null when no counterpart is known). */
  modern: string | null;
  group: RuleGroupId;
  type: RuleType;
  /** Only exists in the legacy name family: newer versions replaced it by a differently shaped rule, so it is never sent to them. */
  legacyOnly?: true;
  /** Minecraft's own default, shown next to the reset button. */
  default: RuleValue;
  label: Bilingual;
  help: Bilingual;
};

export const RULE_GROUPS: { id: RuleGroupId; title: Bilingual }[] = [
  { id: "world", title: { en: "World & time", ar: "العالم والوقت" } },
  { id: "mobs", title: { en: "Mobs", ar: "الكائنات الحية" } },
  { id: "players", title: { en: "Players", ar: "اللاعبون" } },
  { id: "chat", title: { en: "Chat & messages", ar: "الدردشة والرسائل" } },
  { id: "fire", title: { en: "Fire & blocks", ar: "النار والمكعبات" } },
  { id: "misc", title: { en: "Misc", ar: "متنوعة" } },
];

const bool = { kind: "boolean" } as const;
const int = (min: number, max: number): RuleType => ({ kind: "int", min, max });

export const GAME_RULES: GameRule[] = [
  { id: "doDaylightCycle", modern: "advance_time", group: "world", type: bool, default: true, label: { en: "Day and night cycle", ar: "دورة النهار والليل" }, help: { en: "Time of day moves on. Turn off to freeze the sun where it is.", ar: "يتقدم الوقت من نهار إلى ليل. أوقفها لتثبيت الشمس مكانها." } },
  { id: "doWeatherCycle", modern: "advance_weather", group: "world", type: bool, default: true, label: { en: "Weather changes", ar: "تغيّر الطقس" }, help: { en: "Rain and thunderstorms start and stop on their own.", ar: "يبدأ المطر والعواصف الرعدية وتنتهي من تلقاء نفسها." } },
  { id: "randomTickSpeed", modern: "random_tick_speed", group: "world", type: int(0, 4096), default: 3, label: { en: "Random tick speed", ar: "سرعة التحديث العشوائي" }, help: { en: "How fast crops, saplings and grass grow. Minecraft default is 3.", ar: "سرعة نمو المحاصيل والشتلات والعشب. الافتراضي في ماينكرافت 3." } },

  { id: "mobGriefing", modern: "mob_griefing", group: "mobs", type: bool, default: true, label: { en: "Mob griefing", ar: "تخريب الوحوش" }, help: { en: "Creepers, endermen and other mobs may change or destroy blocks.", ar: "قد يغيّر الكريبر والإندرمان وغيرهما المكعبات أو يدمّرها." } },
  { id: "doMobSpawning", modern: "spawn_mobs", group: "mobs", type: bool, default: true, label: { en: "Natural mob spawning", ar: "ظهور الكائنات الطبيعي" }, help: { en: "Mobs appear on their own. Turn off for a calm world.", ar: "تظهر الكائنات الحية من تلقاء نفسها. أوقفها للحصول على عالم هادئ." } },
  { id: "doInsomnia", modern: "spawn_phantoms", group: "mobs", type: bool, default: true, label: { en: "Phantoms", ar: "الفانتوم" }, help: { en: "Phantoms appear when players go without sleep.", ar: "تظهر الفانتوم عندما يمرّ اللاعبون دون نوم." } },
  { id: "doPatrolSpawning", modern: "spawn_patrols", group: "mobs", type: bool, default: true, label: { en: "Pillager patrols", ar: "دوريات النهّابين" }, help: { en: "Pillager patrols roam the world.", ar: "تجوب دوريات النهّابين أنحاء العالم." } },
  { id: "doTraderSpawning", modern: "spawn_wandering_traders", group: "mobs", type: bool, default: true, label: { en: "Wandering traders", ar: "التاجر المتجول" }, help: { en: "Wandering traders and their llamas appear.", ar: "يظهر التاجر المتجول مع اللاما الخاصة به." } },
  { id: "doMobLoot", modern: "mob_drops", group: "mobs", type: bool, default: true, label: { en: "Mob loot", ar: "غنائم الوحوش" }, help: { en: "Mobs drop items and experience when killed.", ar: "تُسقط الكائنات عناصر وخبرة عند قتلها." } },
  { id: "forgiveDeadPlayers", modern: "forgive_dead_players", group: "mobs", type: bool, default: true, label: { en: "Forgive dead players", ar: "مسامحة اللاعبين الموتى" }, help: { en: "Angry mobs calm down when the player they hunt dies.", ar: "تهدأ الكائنات الغاضبة عندما يموت اللاعب الذي تلاحقه." } },
  { id: "universalAnger", modern: "universal_anger", group: "mobs", type: bool, default: false, label: { en: "Universal anger", ar: "الغضب الشامل" }, help: { en: "Angry mobs attack any nearby player, not only the one who angered them.", ar: "تهاجم الكائنات الغاضبة أي لاعب قريب وليس من أغضبها فقط." } },
  { id: "maxEntityCramming", modern: "max_entity_cramming", group: "mobs", type: int(0, 1000), default: 24, label: { en: "Entity cramming limit", ar: "حد تكدس الكائنات" }, help: { en: "Entities packed into one block take damage above this number. 0 turns it off. Default 24.", ar: "تتضرر الكائنات المتكدسة في مكعب واحد عند تجاوز هذا العدد. القيمة 0 تعطّله. الافتراضي 24." } },

  { id: "keepInventory", modern: "keep_inventory", group: "players", type: bool, default: false, label: { en: "Keep inventory on death", ar: "الاحتفاظ بالمخزون عند الموت" }, help: { en: "Players keep their items and experience when they die.", ar: "يحتفظ اللاعبون بعناصرهم وخبرتهم عند الموت." } },
  { id: "doImmediateRespawn", modern: "immediate_respawn", group: "players", type: bool, default: false, label: { en: "Instant respawn", ar: "إعادة الظهور الفورية" }, help: { en: "Skip the death screen and respawn at once.", ar: "تخطّي شاشة الموت والظهور من جديد فوراً." } },
  { id: "naturalRegeneration", modern: "natural_health_regeneration", group: "players", type: bool, default: true, label: { en: "Natural health regeneration", ar: "تجدد الصحة الطبيعي" }, help: { en: "Health comes back by itself while the hunger bar is full.", ar: "تعود الصحة تلقائياً ما دام شريط الجوع ممتلئاً." } },
  { id: "playersSleepingPercentage", modern: "players_sleeping_percentage", group: "players", type: int(0, 100), default: 100, label: { en: "Sleeping players needed", ar: "نسبة النائمين لتخطي الليل" }, help: { en: "Percent of players who must sleep to skip the night. Default 100.", ar: "النسبة المئوية من اللاعبين التي يجب أن تنام لتخطي الليل. الافتراضي 100." } },
  { id: "spawnRadius", modern: "respawn_radius", group: "players", type: int(0, 1024), default: 10, label: { en: "Spawn radius", ar: "نطاق الظهور" }, help: { en: "How many blocks around the world spawn players appear in. Default 10.", ar: "عدد المكعبات حول نقطة ظهور العالم التي يظهر فيها اللاعبون. الافتراضي 10." } },
  { id: "fallDamage", modern: "fall_damage", group: "players", type: bool, default: true, label: { en: "Fall damage", ar: "ضرر السقوط" }, help: { en: "Players take damage when they fall.", ar: "يتضرر اللاعبون عند السقوط." } },
  { id: "fireDamage", modern: "fire_damage", group: "players", type: bool, default: true, label: { en: "Fire damage", ar: "ضرر النار" }, help: { en: "Players take damage from fire and lava.", ar: "يتضرر اللاعبون من النار واللافا." } },
  { id: "drowningDamage", modern: "drowning_damage", group: "players", type: bool, default: true, label: { en: "Drowning damage", ar: "ضرر الغرق" }, help: { en: "Players take damage when they run out of air.", ar: "يتضرر اللاعبون عند نفاد الهواء." } },
  { id: "freezeDamage", modern: "freeze_damage", group: "players", type: bool, default: true, label: { en: "Freezing damage", ar: "ضرر التجمّد" }, help: { en: "Players take damage while stuck in powder snow.", ar: "يتضرر اللاعبون أثناء وجودهم في الثلج المسحوق." } },

  { id: "announceAdvancements", modern: "show_advancement_messages", group: "chat", type: bool, default: true, label: { en: "Announce advancements", ar: "إعلان الإنجازات" }, help: { en: "Advancements are announced to everyone in chat.", ar: "تُعلن الإنجازات للجميع في الدردشة." } },
  { id: "showDeathMessages", modern: "show_death_messages", group: "chat", type: bool, default: true, label: { en: "Death messages", ar: "رسائل الموت" }, help: { en: "Death messages appear in chat.", ar: "تظهر رسائل الموت في الدردشة." } },
  { id: "sendCommandFeedback", modern: "send_command_feedback", group: "chat", type: bool, default: true, label: { en: "Command feedback", ar: "ردود الأوامر" }, help: { en: "Players see the result of the commands they run.", ar: "يرى اللاعبون نتيجة الأوامر التي ينفذونها." } },
  { id: "commandBlockOutput", modern: "command_block_output", group: "chat", type: bool, default: true, label: { en: "Command block output", ar: "مخرجات كتل الأوامر" }, help: { en: "Command blocks tell admins what they did.", ar: "تُعلم كتل الأوامر المشرفين بما نفّذته." } },
  { id: "logAdminCommands", modern: "log_admin_commands", group: "chat", type: bool, default: true, label: { en: "Log admin commands", ar: "تسجيل أوامر المشرفين" }, help: { en: "Admin commands are written to the server log.", ar: "تُكتب أوامر المشرفين في سجل السيرفر." } },

  { id: "doFireTick", modern: null, legacyOnly: true, group: "fire", type: bool, default: true, label: { en: "Fire spreading", ar: "انتشار النار" }, help: { en: "Fire spreads and burns blocks. Turn off to stop fires from spreading. Minecraft 1.21.11 and newer replaced this rule, so it is only available on older versions.", ar: "تنتشر النار وتحرق المكعبات. أوقفها لمنع انتشار الحرائق. استبدلت ماينكرافت 1.21.11 وما بعدها هذه القاعدة بغيرها، لذا تتوفر في الإصدارات الأقدم فقط." } },
  { id: "doTileDrops", modern: "block_drops", group: "fire", type: bool, default: true, label: { en: "Block drops", ar: "إسقاط المكعبات" }, help: { en: "Broken blocks drop items.", ar: "تُسقط المكعبات المكسورة عناصر." } },
  { id: "doEntityDrops", modern: "entity_drops", group: "fire", type: bool, default: true, label: { en: "Vehicle and frame drops", ar: "إسقاط العربات والإطارات" }, help: { en: "Minecarts, boats and item frames drop items when destroyed.", ar: "تُسقط العربات والقوارب وإطارات العناصر عناصر عند تدميرها." } },

  { id: "doLimitedCrafting", modern: "limited_crafting", group: "misc", type: bool, default: false, label: { en: "Limited crafting", ar: "الصناعة المقيّدة" }, help: { en: "Players can only craft recipes they have unlocked.", ar: "يصنع اللاعبون الوصفات التي فتحوها فقط." } },
  { id: "reducedDebugInfo", modern: "reduced_debug_info", group: "misc", type: bool, default: false, label: { en: "Reduced debug info", ar: "تقليل معلومات التصحيح" }, help: { en: "Hides coordinates and other details on the F3 screen.", ar: "يخفي الإحداثيات وتفاصيل أخرى في شاشة F3." } },
];

/* ───────────── names and versions ───────────── */

/** From this Minecraft version game rules use snake_case ids (keep_inventory) instead of camelCase (keepInventory). */
export const MODERN_RULE_NAMES_FROM = "1.21.11";

export type RuleFamily = "legacy" | "modern";

function numericParts(v: string): number[] | null {
  const m = /^(\d+(?:\.\d+)*)/.exec(v.trim());
  return m ? m[1].split(".").map(Number) : null;
}

/** Which name family a server version uses. Unknown or unparsable versions use the long-standing legacy names. */
export function ruleFamilyFor(version: string | null | undefined, threshold = MODERN_RULE_NAMES_FROM): RuleFamily {
  const v = numericParts(version ?? "");
  const t = numericParts(threshold)!;
  if (!v) return "legacy";
  for (let i = 0; i < Math.max(v.length, t.length); i++) {
    const d = (v[i] ?? 0) - (t[i] ?? 0);
    if (d !== 0) return d > 0 ? "modern" : "legacy";
  }
  return "modern";
}

/** Names to try for a rule, preferred family first. A rule with no known counterpart only has one. */
export function ruleNames(rule: GameRule, family: RuleFamily): string[] {
  const names = family === "modern" ? [rule.modern ?? rule.id, rule.modern ? rule.id : null] : [rule.id, rule.modern];
  return names.filter((n): n is string => !!n);
}

const NAME_INDEX: Map<string, GameRule> = new Map(GAME_RULES.flatMap((r) => [[r.id, r] as const, ...(r.modern ? [[r.modern, r] as const] : [])]));

export function ruleByName(name: string): GameRule | null {
  return NAME_INDEX.get(name) ?? null;
}

/* ───────────── validation and commands ───────────── */

export type ValueResult = { ok: true; value: RuleValue } | { ok: false; reason: "badValue" };

/** Accepts a real boolean / integer, or exactly "true" / "false" / an optionally signed decimal integer string. Anything else is refused. */
export function validateRuleValue(type: RuleType, input: unknown): ValueResult {
  if (type.kind === "boolean") {
    if (input === true || input === "true") return { ok: true, value: true };
    if (input === false || input === "false") return { ok: true, value: false };
    return { ok: false, reason: "badValue" };
  }
  const n = typeof input === "number" ? input : typeof input === "string" && /^-?\d{1,9}$/.test(input) ? Number(input) : NaN;
  return Number.isInteger(n) && n >= type.min && n <= type.max ? { ok: true, value: n } : { ok: false, reason: "badValue" };
}

export type CommandResult = { ok: true; command: string; rule: GameRule; value: RuleValue } | { ok: false; reason: "unknownRule" | "badValue" };

/** `gamerule <name> <value>` for a catalogue rule and a valid value; never anything else. */
export function buildSetCommand(name: unknown, value: unknown): CommandResult {
  const rule = typeof name === "string" ? ruleByName(name) : null;
  if (!rule) return { ok: false, reason: "unknownRule" };
  const v = validateRuleValue(rule.type, value);
  if (!v.ok) return { ok: false, reason: "badValue" };
  return { ok: true, command: `gamerule ${name} ${v.value}`, rule, value: v.value };
}

/** `gamerule <name>` (a read) for a catalogue rule name, or null. */
export function buildQueryCommand(name: unknown): string | null {
  return typeof name === "string" && NAME_INDEX.has(name) ? `gamerule ${name}` : null;
}

/* ───────────── reading the server's reply ───────────── */

/** `name` is null when the error line does not repeat the rule name. */
export type ParsedReply = { kind: "value" | "set"; name: string; raw: string } | { kind: "unknown"; name: string | null };

/** "[12:00:00] [Server thread/INFO]:" or "[12:00:00 INFO]:" (optionally with a Forge-style logger tag), or nothing for raw output. */
const HEADER = /^(?:\d{4}-\d{2}-\d{2}T[\d:.]+Z\s+)?(?:\[\d{1,2}:\d{2}:\d{2}(?:\.\d+)?(?: [A-Z]+)?\](?:\s*\[[\w ./$-]{1,80}(?:\/(?:INFO|WARN|ERROR))?\]){0,2}:?\s+)?/;
/** A rule change an operator or RCON made is broadcast to the log as `[Rcon: Gamerule x is now set to: v]` (or `[Name: ...]`). */
const BROADCAST = /^\[Rcon: (Gamerule .+)\]$/;
const REPLY = /^Gamerule (?:minecraft:)?([a-z][A-Za-z0-9_]{0,63}) is (currently|now) set to: (true|false|-?\d{1,10})$/;
/** The Brigadier error context line: `gamerule <name> [value]<--[HERE]`, with or without the name (some builds print only the command word). */
const HERE = /^\/?gamerule(?:\s+(?:minecraft:)?([A-Za-z0-9_]{1,64}))?(?:\s+\S{1,16})?\s*<--\[HERE\]$/;
const INLINE_UNKNOWN = /^Unknown or incomplete command, see below for error: \/?gamerule\s+(?:minecraft:)?([A-Za-z0-9_]{1,64})(?:\s+\S{1,16})?$/;

/**
 * One console line → the server's own game rule reply, or null. Only lines shaped like the server's reply count:
 * the text after the log header must BE the reply (chat, say, whispers, kick reasons and plugin broadcasts never start like that),
 * and anything isPlayerText flags is refused first.
 */
export function parseGameruleLine(line: string): ParsedReply | null {
  const text = line.replace(/\r?\n$/, "");
  if (text.length > 400 || isPlayerText(text)) return null;
  let body = text.slice(HEADER.exec(text)?.[0].length ?? 0);
  body = BROADCAST.exec(body)?.[1] ?? body;
  const reply = REPLY.exec(body);
  if (reply) return { kind: reply[2] === "now" ? "set" : "value", name: reply[1], raw: reply[3] };
  const unknown = HERE.exec(body) ?? INLINE_UNKNOWN.exec(body);
  return unknown ? { kind: "unknown", name: unknown[1] ?? null } : null;
}

/* ───────────── the command's own output (RCON) ───────────── */

export type OutputReply = { kind: "value" | "set"; raw: string } | { kind: "unknown" } | { kind: "rejected" } | { kind: "empty" } | { kind: "other" };

/**
 * The output of `gamerule ...` as the runtime returned it (rcon-cli prints exactly the answer to our command, so it is trusted without a log header).
 * Colour codes and ANSI are stripped, every line is trimmed, and only an answer for the asked rule counts.
 */
export function parseGameruleOutput(output: string, name: string): OutputReply {
  const lines = output.replace(/\x1b\[[0-9;]*m/g, "").replace(/§./g, "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return { kind: "empty" };
  for (const line of lines) {
    const m = REPLY.exec(BROADCAST.exec(line)?.[1] ?? line);
    if (m && m[1] === name) return { kind: m[2] === "now" ? "set" : "value", raw: m[3] };
  }
  if (lines.some((l) => /^Incorrect argument for command/.test(l))) return { kind: "rejected" };
  if (lines.some((l) => /^Unknown or incomplete command/.test(l) || HERE.test(l))) return { kind: "unknown" };
  return { kind: "other" };
}

/** What the server told us about one rule. "log" means the runtime cannot return output: the reply has to be read from the console log. */
export type RuleAnswer = { kind: "value"; value: RuleValue } | { kind: "unknown" } | { kind: "silent" } | { kind: "log" };

/** Answer to a query (`gamerule <name>`). A missing output means the log must be read; an empty or unrelated one is silence. */
export function answerQuery(rule: GameRule, name: string, output: string | undefined): RuleAnswer {
  if (output === undefined) return { kind: "log" };
  const r = parseGameruleOutput(output, name);
  if (r.kind === "value" || r.kind === "set") {
    const value = replyValue(rule, r.raw);
    return value === null ? { kind: "silent" } : { kind: "value", value };
  }
  return r.kind === "unknown" ? { kind: "unknown" } : { kind: "silent" };
}

/** Error texts of a set that did not take effect (also the machine-readable signal the browser uses to try the other name family). */
export const GAMERULE_ERR = {
  unknown: "That game rule does not exist on this server version",
  noConfirm: "The server did not confirm the change",
  mismatch: "The server reported a different value than the one you set",
  rejected: "That value is not allowed for this game rule",
} as const;

export type SetOutcome = { ok: true; confirmed: boolean; value?: RuleValue } | { ok: false; error: (typeof GAMERULE_ERR)[keyof typeof GAMERULE_ERR] };

/** Judges the output of `gamerule <name> <value>`: confirmed only by "is now set to: <the value we sent>". */
export function confirmSet(rule: GameRule, name: string, requested: RuleValue, output: string | undefined): SetOutcome {
  if (output === undefined) return { ok: true, confirmed: false };
  const r = parseGameruleOutput(output, name);
  if (r.kind === "set" || r.kind === "value") {
    const v = replyValue(rule, r.raw);
    return v === requested && r.kind === "set" ? { ok: true, confirmed: true, value: v } : { ok: false, error: GAMERULE_ERR.mismatch };
  }
  if (r.kind === "unknown") return { ok: false, error: GAMERULE_ERR.unknown };
  if (r.kind === "rejected") return { ok: false, error: GAMERULE_ERR.rejected };
  return { ok: false, error: GAMERULE_ERR.noConfirm };
}

/** True when the version string is a real release number (a garbled one falls back to legacy names and gets one retry with the other family). */
export function versionKnown(version: string | null | undefined): boolean {
  return numericParts(version ?? "") !== null;
}

/** The value a reply carries for a rule, in the rule's type; null when it does not fit (a boolean rule answering "5"). */
export function replyValue(rule: GameRule, raw: string): RuleValue | null {
  const v = validateRuleValue(rule.type, raw);
  return v.ok ? v.value : null;
}

/* ───────────── per-rule state machine ───────────── */

export type RuleStatus = "unknown" | "reading" | "known" | "setting" | "unsupported" | "timeout" | "failed";
/** `nameIdx` is the entry of ruleNames() currently in use; `pending` is the value being set. */
export type RuleState = { status: RuleStatus; value?: RuleValue; nameIdx: number; pending?: RuleValue };
export type RuleEvent =
  | { type: "read" }
  | { type: "set"; value: RuleValue }
  | { type: "reply"; kind: "value" | "set"; value: RuleValue }
  | { type: "unknownName" }
  | { type: "timeout" }
  | { type: "sendFailed" };

export const INITIAL_RULE_STATE: RuleState = { status: "unknown", nameIdx: 0 };

/**
 * Transitions: reads and sets move to "reading" / "setting"; a matching reply makes the rule "known" (a set is confirmed by the re-read
 * and must match what was sent, otherwise "failed"); an unknown-name reply tries the other name family once and only then marks the rule
 * "unsupported" (its control stays disabled); a missing reply is "timeout"; a failed send is "failed". `candidates` is ruleNames().
 */
export function reduceRule(state: RuleState, ev: RuleEvent, candidates: string[]): RuleState {
  switch (ev.type) {
    case "read":
      return state.status === "unsupported" ? state : { ...state, status: "reading", pending: undefined };
    case "set":
      return state.status === "unsupported" ? state : { ...state, status: "setting", pending: ev.value };
    case "reply":
      if (state.pending !== undefined && state.status === "setting") return ev.value === state.pending ? { status: "known", value: ev.value, nameIdx: state.nameIdx } : { status: "failed", value: ev.value, nameIdx: state.nameIdx };
      return { status: "known", value: ev.value, nameIdx: state.nameIdx };
    case "unknownName":
      return state.nameIdx + 1 < candidates.length ? { ...state, status: state.pending !== undefined ? "setting" : "reading", nameIdx: state.nameIdx + 1 } : { status: "unsupported", nameIdx: state.nameIdx };
    case "timeout":
      return { ...state, status: "timeout", pending: undefined };
    case "sendFailed":
      return { ...state, status: "failed", pending: undefined };
  }
}

/* ───────────── limits, search, availability ───────────── */

/** At most this many rules are queried per press of "Read current values". */
export const READ_MAX_RULES = 40;
/** Pause between two queries so the console and the log are not flooded. */
export const READ_GAP_MS = 150;

export type Availability = "ok" | "offline" | "bedrock" | "proxy" | "noPermission";

export function gameRulesAvailability(s: { bedrock: boolean; proxy: boolean; running: boolean; canConsole: boolean }): Availability {
  if (s.bedrock) return "bedrock";
  if (s.proxy) return "proxy";
  if (!s.canConsole) return "noPermission";
  return s.running ? "ok" : "offline";
}

/** Rules whose English or Arabic label, help or name contains every word typed (Arabic spelling variants and digits are folded). */
export function filterRules(rules: GameRule[], query: string): GameRule[] {
  const words = normalizeSearch(query.replace(/_/g, " ")).split(" ").filter(Boolean);
  if (!words.length) return rules;
  return rules.filter((r) => {
    const hay = normalizeSearch(`${r.label.en} ${r.label.ar} ${r.help.en} ${r.help.ar} ${r.id} ${r.modern ?? ""}`.replace(/_/g, " "));
    return words.every((w) => hay.includes(w));
  });
}
