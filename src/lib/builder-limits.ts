/**
 * Custom server builder limits and quotes (pure, client-safe). Shared by the storefront, the admin preview and checkout.
 *
 * RAM is the billed base (pricePerGbQar). vCPU, NVMe, player slots and backups follow RAM and are included unless the
 * formula prices an extra unit. Extras (extra vCPU, disk, ports, backups, databases, player slots) are optional: each has a
 * per-unit QAR price (0 = included) and a public cap (0 = not offered). Admins get caps × adminCapMultiplier and may
 * raise the RAM ceiling to adminMaxRamGb. Every total is in minor units (1 QAR = 100).
 */
import { DEFAULT_PLAN_CONFIG, clampRam, nvmeFor, monthlyPriceMinor, ramStops, vcpuFor, type PlanConfig } from "./plan-config";
import { maxPlayersForRam } from "./packages";

export const EXTRA_KEYS = ["vcpu", "diskGb", "ports", "backups", "databases", "players"] as const;
export type ExtraKey = (typeof EXTRA_KEYS)[number];
export type BuilderExtras = Record<ExtraKey, number>;
export const NO_EXTRAS: BuilderExtras = { vcpu: 0, diskGb: 0, ports: 0, backups: 0, databases: 0, players: 0 };

const EXTRA_META: Record<ExtraKey, { label: string; unit: string }> = {
  vcpu: { label: "Extra vCPU", unit: "cores" },
  diskGb: { label: "Extra NVMe disk", unit: "GB" },
  ports: { label: "Extra port", unit: "port" },
  backups: { label: "Extra backup slots", unit: "slots" },
  databases: { label: "Extra databases", unit: "databases" },
  players: { label: "Extra player slots", unit: "players" },
};

export type LimitRow = {
  id: "ram" | "vcpu" | "disk" | "players" | "backups" | "ports" | "databases";
  label: string;
  unit: string;
  /** total for this resource (formula + extras) */
  qty: number;
  min: number;
  max: number;
  /** extra units bought on top of the formula / included amount */
  extraQty: number;
  extraMax: number;
  /** minor units per billed unit (RAM: per GB; extras: per extra unit), 0 = included */
  unitPrice: number;
  /** minor units for this line */
  subtotal: number;
  included: boolean;
  /** true when the selection sits at the highest value allowed for this viewer right now */
  atCap: boolean;
  /** Customer-facing badge text, e.g. "Max reached: plan maximum 16 GB" */
  capReason: string | null;
};

export type LimitBreakdown = { rows: LimitRow[]; monthlyMinor: number; ramMax: number; ramCapReason: string | null };

export type BuilderCtx = { isAdmin?: boolean; availableRamGb?: number };

/** Public cap per extra, or the admin cap (public × adminCapMultiplier) for admins. */
export function extraCaps(cfg: PlanConfig, isAdmin = false): BuilderExtras {
  const m = isAdmin ? Math.max(1, cfg.adminCapMultiplier) : 1;
  return {
    vcpu: cfg.extraVcpuMax * m,
    diskGb: cfg.extraDiskMaxGb * m,
    ports: cfg.extraPortsMax * m,
    backups: cfg.extraBackupsMax * m,
    databases: cfg.databasesMax * m,
    players: cfg.extraPlayersMax * m,
  };
}

/** Whole-QAR unit price per extra key (0 = included). */
export function extraUnitPriceQar(cfg: PlanConfig): BuilderExtras {
  return {
    vcpu: cfg.extraVcpuPriceQar,
    diskGb: cfg.extraDiskPriceQar,
    ports: cfg.extraPortPriceQar,
    backups: cfg.extraBackupPriceQar,
    databases: cfg.databasePriceQar,
    players: cfg.extraPlayersPriceQar,
  };
}

/** RAM ceiling for this viewer, and the free-RAM figure that applies (admins with the override flag ignore the pool). */
export function ramBounds(cfg: PlanConfig, ctx: BuilderCtx = {}) {
  const isAdmin = ctx.isAdmin === true;
  const ceilingGb = isAdmin && cfg.adminMaxRamGb > cfg.maxRamGb ? cfg.adminMaxRamGb : cfg.maxRamGb;
  const bypassPool = isAdmin && cfg.adminOverrideNodeCapacity;
  const availForRam = bypassPool ? undefined : ctx.availableRamGb;
  return { effCfg: { ...cfg, maxRamGb: ceilingGb } as PlanConfig, availForRam, ceilingGb };
}

/** Highest RAM this viewer can pick right now (plan, admin ceiling and free pool). */
export function ramMaxFor(cfg: PlanConfig, ctx: BuilderCtx = {}): number {
  const { effCfg, availForRam } = ramBounds(cfg, ctx);
  const stops = ramStops(effCfg, availForRam);
  return stops[stops.length - 1];
}

/**
 * Strict input check for one quantity. Only finite numbers that are whole and not negative pass; NaN, Infinity,
 * negatives, decimals and strings (numeric or not) are rejected with a clean message. Missing values count as 0.
 * Range clamping (min / max / step) is the caller's job.
 */
export function parseWholeNumber(label: string, raw: unknown): { ok: true; value: number } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, value: 0 };
  if (typeof raw !== "number") return { ok: false, error: `${label} must be a number` };
  if (!Number.isFinite(raw)) return { ok: false, error: `${label} must be a finite number` };
  if (raw < 0) return { ok: false, error: `${label} can't be negative` };
  if (!Number.isInteger(raw)) return { ok: false, error: `${label} must be a whole number` };
  return { ok: true, value: raw === 0 ? 0 : raw }; // normalises -0 to 0
}

export type BuilderSpec = {
  ramGb: number;
  cpuCores: number;
  storageGb: number;
  maxPlayers: number;
  backupSlots: number;
  databases: number;
  dedicatedPorts: number;
};

export type BuilderLine = { label: string; qty: number; unit: string; amount: number };

export type BuilderQuote =
  | { ok: true; spec: BuilderSpec; extras: BuilderExtras; lines: BuilderLine[]; monthlyMinor: number; notes: string[] }
  | { ok: false; error: string };

/**
 * Authoritative quote for a custom build. Validates every value, clamps to the caps for this viewer and prices the result
 * from the formula. Used by checkout (server) and by the live preview (client) with the same inputs.
 */
export function quoteBuilder(cfg: PlanConfig, req: { ramGb?: unknown; extras?: unknown }, ctx: BuilderCtx = {}): BuilderQuote {
  if (!req || typeof req !== "object") return { ok: false, error: "Choose your server RAM and extras, then try again" };
  const ram = parseWholeNumber("RAM", req.ramGb);
  if (!ram.ok) return ram;
  if (req.extras !== undefined && req.extras !== null && (typeof req.extras !== "object" || Array.isArray(req.extras))) {
    return { ok: false, error: "Extras must be a list of quantities" };
  }
  const raw = (req.extras ?? {}) as Record<string, unknown>;
  const notes: string[] = [];
  const { effCfg, availForRam } = ramBounds(cfg, ctx);
  const ramGb = clampRam(ram.value, effCfg, availForRam);
  if (ramGb !== ram.value) notes.push(`RAM set to ${ramGb} GB, the nearest value you can order`);

  const caps = extraCaps(cfg, ctx.isAdmin === true);
  const extras: BuilderExtras = { ...NO_EXTRAS };
  for (const k of EXTRA_KEYS) {
    const p = parseWholeNumber(EXTRA_META[k].label, raw[k]);
    if (!p.ok) return p;
    extras[k] = Math.min(caps[k], p.value);
    if (extras[k] !== p.value) notes.push(`${EXTRA_META[k].label} limited to ${caps[k]} ${EXTRA_META[k].unit}`);
  }

  const price = extraUnitPriceQar(cfg);
  const lines: BuilderLine[] = [{ label: `${ramGb} GB RAM`, qty: ramGb, unit: "GB", amount: monthlyPriceMinor(ramGb, cfg) }];
  for (const k of EXTRA_KEYS) {
    if (extras[k] === 0) continue;
    lines.push({ label: `${EXTRA_META[k].label} × ${extras[k]}`, qty: extras[k], unit: EXTRA_META[k].unit, amount: extras[k] * price[k] * 100 });
  }
  const spec: BuilderSpec = {
    ramGb,
    cpuCores: vcpuFor(ramGb, cfg.vcpuTiers) + extras.vcpu,
    storageGb: nvmeFor(ramGb, cfg) + extras.diskGb,
    maxPlayers: maxPlayersForRam(ramGb, cfg) + extras.players,
    backupSlots: cfg.backupSlotsIncluded + extras.backups,
    databases: cfg.databasesIncluded + extras.databases,
    dedicatedPorts: (cfg.dedicatedPortIncluded ? 1 : 0) + extras.ports,
  };
  return { ok: true, spec, extras, lines, monthlyMinor: lines.reduce((a, l) => a + l.amount, 0), notes };
}

/** Itemized limits for the storefront card: quantity, min, max, unit price, subtotal and cap badges for every resource. */
export function builderBreakdown(cfg: PlanConfig, ram: number, availableRamGb: number, opts: { isAdmin?: boolean; extras?: Partial<BuilderExtras> } = {}): LimitBreakdown {
  const ctx: BuilderCtx = { isAdmin: opts.isAdmin, availableRamGb };
  const { effCfg, availForRam, ceilingGb } = ramBounds(cfg, ctx);
  const stops = ramStops(effCfg, availForRam);
  const ramMax = stops[stops.length - 1];
  const ramQty = clampRam(ram, effCfg, availForRam);
  const ramBound = ramQty >= ramMax;
  const ramCapReason = ramBound
    ? ramMax < ceilingGb
      ? `Max reached: Node capacity, ${Number.isFinite(availableRamGb) ? Math.max(0, Math.floor(availableRamGb)) : 0} GB free right now`
      : ceilingGb > cfg.maxRamGb
        ? `Max reached: admin limit ${ceilingGb} GB`
        : `Max reached: plan maximum ${cfg.maxRamGb} GB`
    : null;

  const caps = extraCaps(cfg, opts.isAdmin === true);
  const sel = (k: ExtraKey) => Math.min(caps[k], Math.max(0, Math.floor(Number(opts.extras?.[k]) || 0)));
  const price = extraUnitPriceQar(cfg);
  const extraReason = (k: ExtraKey, n: number) =>
    caps[k] > 0 && n >= caps[k] ? `Max reached: ${caps[k]} ${EXTRA_META[k].unit} ${opts.isAdmin === true && cfg.adminCapMultiplier > 1 ? "admin limit" : "plan limit"}` : null;

  const row = (p: {
    id: LimitRow["id"];
    label: string;
    unit: string;
    qty: number;
    min: number;
    max: number;
    extraKey?: ExtraKey;
    extraQty?: number;
    scaledByRam: boolean;
    pricedPerGb?: boolean;
  }): LimitRow => {
    if (p.pricedPerGb) {
      const unitPrice = Math.round(cfg.pricePerGbQar * 100);
      return { id: p.id, label: p.label, unit: p.unit, qty: p.qty, min: p.min, max: p.max, extraQty: 0, extraMax: 0, unitPrice, subtotal: p.qty * unitPrice, included: false, atCap: ramCapReason !== null, capReason: ramCapReason };
    }
    const k = p.extraKey!;
    const n = p.extraQty ?? 0;
    const unitPrice = price[k] * 100;
    // The node/plan RAM ceiling is explained once, under the RAM slider; resources that follow RAM never repeat it.
    const capReason = extraReason(k, n);
    return { id: p.id, label: p.label, unit: p.unit, qty: p.qty, min: p.min, max: p.max, extraQty: n, extraMax: caps[k], unitPrice, subtotal: n * unitPrice, included: unitPrice === 0, atCap: capReason !== null, capReason };
  };

  const eV = sel("vcpu");
  const eD = sel("diskGb");
  const eP = sel("players");
  const eB = sel("backups");
  const eDb = sel("databases");
  const ePort = sel("ports");
  const portBase = cfg.dedicatedPortIncluded ? 1 : 0;
  const rows: LimitRow[] = [
    row({ id: "ram", label: "RAM", unit: "GB", qty: ramQty, min: cfg.minRamGb, max: ramMax, scaledByRam: false, pricedPerGb: true }),
    row({ id: "vcpu", label: "vCPU", unit: "cores", qty: vcpuFor(ramQty, cfg.vcpuTiers) + eV, min: vcpuFor(cfg.minRamGb, cfg.vcpuTiers), max: vcpuFor(ramMax, cfg.vcpuTiers) + caps.vcpu, extraKey: "vcpu", extraQty: eV, scaledByRam: true }),
    row({ id: "disk", label: "NVMe disk", unit: "GB", qty: nvmeFor(ramQty, cfg) + eD, min: nvmeFor(cfg.minRamGb, cfg), max: nvmeFor(ramMax, cfg) + caps.diskGb, extraKey: "diskGb", extraQty: eD, scaledByRam: true }),
    row({ id: "players", label: "Player slots", unit: "players", qty: maxPlayersForRam(ramQty, cfg) + eP, min: maxPlayersForRam(cfg.minRamGb, cfg), max: maxPlayersForRam(ramMax, cfg) + caps.players, extraKey: "players", extraQty: eP, scaledByRam: true }),
    row({ id: "backups", label: "Backup slots", unit: "slots", qty: cfg.backupSlotsIncluded + eB, min: cfg.backupSlotsIncluded, max: cfg.backupSlotsIncluded + caps.backups, extraKey: "backups", extraQty: eB, scaledByRam: false }),
    row({ id: "ports", label: "Dedicated port", unit: "port", qty: portBase + ePort, min: portBase, max: portBase + caps.ports, extraKey: "ports", extraQty: ePort, scaledByRam: false }),
    row({ id: "databases", label: "Databases", unit: "databases", qty: cfg.databasesIncluded + eDb, min: cfg.databasesIncluded, max: cfg.databasesIncluded + caps.databases, extraKey: "databases", extraQty: eDb, scaledByRam: false }),
  ];
  return { rows, monthlyMinor: rows.reduce((a, r) => a + r.subtotal, 0), ramMax, ramCapReason };
}

/**
 * Documented example build (used by the tests and ZIMAOS_DEPLOY.md). The example formula shows what an admin might set;
 * the shipped defaults price every extra at 0 and offer none, so the default total is RAM only.
 */
export const EXAMPLE_FORMULA: PlanConfig = {
  ...DEFAULT_PLAN_CONFIG,
  extraVcpuPriceQar: 5,
  extraVcpuMax: 4,
  extraDiskPriceQar: 1,
  extraDiskMaxGb: 100,
  extraBackupPriceQar: 2,
  extraBackupsMax: 4,
  databasePriceQar: 10,
  databasesMax: 2,
  extraPlayersPriceQar: 1,
  extraPlayersMax: 40,
};

export const EXAMPLE_BUILD = { ramGb: 6, extras: { vcpu: 2, diskGb: 40, ports: 0, backups: 2, databases: 1, players: 20 } as Partial<BuilderExtras> };

/** Prints the example as exact lines: specs, the caps, and the QAR cost of each line. */
export function describeExampleBuild(cfg: PlanConfig = EXAMPLE_FORMULA): { specLines: string[]; capLines: string[]; costLines: string[]; totalQar: number } {
  const q = quoteBuilder(cfg, { ramGb: EXAMPLE_BUILD.ramGb, extras: EXAMPLE_BUILD.extras }, { isAdmin: false, availableRamGb: 16 });
  if (!q.ok) throw new Error(q.error);
  const caps = extraCaps(cfg, false);
  const qar = (minor: number) => `${(minor / 100).toFixed(2)} QAR`;
  return {
    specLines: [
      `RAM ${q.spec.ramGb} GB`,
      `vCPU ${q.spec.cpuCores} cores`,
      `NVMe disk ${q.spec.storageGb} GB`,
      `Player slots ${q.spec.maxPlayers}`,
      `Backup slots ${q.spec.backupSlots}`,
      `Databases ${q.spec.databases}`,
      `Dedicated ports ${q.spec.dedicatedPorts}`,
    ],
    capLines: [
      `Extra vCPU max ${caps.vcpu} cores`,
      `Extra NVMe max ${caps.diskGb} GB`,
      `Extra backup slots max ${caps.backups}`,
      `Extra databases max ${caps.databases}`,
      `Extra player slots max ${caps.players}`,
      `Extra ports max ${caps.ports}`,
    ],
    costLines: q.lines.map((l) => `${l.label}: ${qar(l.amount)}`),
    totalQar: q.monthlyMinor / 100,
  };
}

/** Which extra a limits-card row controls (RAM has none). */
export const EXTRA_FOR_ROW: Record<LimitRow["id"], ExtraKey | null> = { ram: null, vcpu: "vcpu", disk: "diskGb", players: "players", backups: "backups", ports: "ports", databases: "databases" };
