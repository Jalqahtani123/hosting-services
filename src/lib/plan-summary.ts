/** What a customer's plan includes, in plain words (pure, unit-tested). */
export type PlanSummaryInput = { ramGb: number; cpuCores: number; storageGb: number; maxPlayers: number | null; backupSlots: number; databases: number };

export type PlanLine = { key: "ram" | "cpu" | "disk" | "players" | "backups" | "databases"; label: string; value: string; hint: string };

export function planLines(s: PlanSummaryInput, backupsUsed: number): PlanLine[] {
  const n = (v: number, one: string, many: string) => `${v} ${v === 1 ? one : many}`;
  return [
    { key: "ram", label: "Memory (RAM)", value: `${s.ramGb} GB`, hint: "How much the game can use at once. More RAM means more players and plugins." },
    { key: "cpu", label: "Processor", value: n(s.cpuCores, "vCPU", "vCPU"), hint: `A vCPU is one slice of the processor. You can use up to ${s.cpuCores * 100}% in total.` },
    { key: "disk", label: "Storage", value: `${s.storageGb} GB`, hint: "Room for your world, plugins and backups' working files." },
    { key: "players", label: "Player slots", value: s.maxPlayers ? String(s.maxPlayers) : "Not limited", hint: "The most players that can be online together." },
    { key: "backups", label: "Backups", value: `${backupsUsed} of ${s.backupSlots} used`, hint: "A backup is a saved copy you can restore." },
    { key: "databases", label: "Databases", value: s.databases ? n(s.databases, "database", "databases") : "None", hint: "Used by some plugins to store data." },
  ];
}
