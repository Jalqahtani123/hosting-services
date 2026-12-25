import { translate, type Lang } from "./i18n-dict";
import { pluralKey } from "./plural";

/** What a customer's plan includes, in plain words (pure, unit-tested). */
export type PlanSummaryInput = { ramGb: number; cpuCores: number; storageGb: number; maxPlayers: number | null; backupSlots: number; databases: number };

export type PlanLine = { key: "ram" | "cpu" | "disk" | "players" | "backups" | "databases"; label: string; value: string; hint: string };

export function planLines(s: PlanSummaryInput, backupsUsed: number, lang: Lang = "en"): PlanLine[] {
  const t = (key: string, vars?: Record<string, string | number>) => translate(lang, key, vars);
  return [
    { key: "ram", label: t("plan.ram.l"), value: `${s.ramGb} GB`, hint: t("plan.ram.h") },
    { key: "cpu", label: t("plan.cpu.l"), value: `${s.cpuCores} vCPU`, hint: t("plan.cpu.h", { pct: s.cpuCores * 100 }) },
    { key: "disk", label: t("plan.disk.l"), value: `${s.storageGb} GB`, hint: t("plan.disk.h") },
    { key: "players", label: t("plan.players.l"), value: s.maxPlayers ? String(s.maxPlayers) : t("plan.players.none"), hint: t("plan.players.h") },
    { key: "backups", label: t("plan.backups.l"), value: t("plan.backups.v", { used: backupsUsed, slots: s.backupSlots }), hint: t("plan.backups.h") },
    { key: "databases", label: t("plan.db.l"), value: s.databases ? t(pluralKey(lang, "plan.db.n", s.databases), { n: s.databases }) : t("plan.db.none"), hint: t("plan.db.h") },
  ];
}
