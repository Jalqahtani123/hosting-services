/**
 * Custom Server Builder transparency (pure, client-safe): every resource with its selectable range, unit rate and line price.
 * The formula prices RAM only; vCPU, NVMe, player slots and backups scale with RAM and are included, so their unit rate is 0
 * ("Free / Included"). Maxima come from the plan formula and from the RAM the node can still sell.
 */
import { maxPlayersForRam } from "./packages";
import { clampRam, nvmeFor, ramStops, vcpuFor, type PlanConfig } from "./plan-config";

export type LimitRow = {
  id: "ram" | "vcpu" | "disk" | "players" | "backups" | "ports" | "databases";
  label: string;
  unit: string;
  qty: number;
  min: number;
  max: number;
  /** minor units per `unit`, 0 = included */
  unitPrice: number;
  /** minor units for this line */
  subtotal: number;
  included: boolean;
  /** true when the selection sits at the highest value allowed right now */
  atCap: boolean;
  capReason: string | null;
};

export type LimitBreakdown = { rows: LimitRow[]; monthlyMinor: number; ramMax: number; ramCapReason: string | null };

export function builderBreakdown(cfg: PlanConfig, ram: number, availableRamGb: number): LimitBreakdown {
  const stops = ramStops(cfg, availableRamGb);
  const ramMax = stops[stops.length - 1];
  const ramQty = clampRam(ram, cfg, availableRamGb);
  const nodeLimited = ramMax < cfg.maxRamGb;
  const ramCapReason = ramQty >= ramMax ? (nodeLimited ? `Node capacity: ${Math.max(0, Math.floor(availableRamGb))} GB free right now` : `Plan maximum: ${cfg.maxRamGb} GB`) : null;
  const unitRam = Math.round(cfg.pricePerGbQar * 100);
  const vcpuAt = (gb: number) => vcpuFor(gb, cfg.vcpuTiers);
  const vcpuMax = vcpuAt(ramMax);
  const vcpuQty = vcpuAt(ramQty);
  const diskMax = nvmeFor(ramMax, cfg);
  const diskQty = nvmeFor(ramQty, cfg);
  const playersMax = maxPlayersForRam(ramMax, cfg);
  const playersQty = maxPlayersForRam(ramQty, cfg);
  const scaled = (qty: number, max: number) => (qty >= max && ramCapReason ? ramCapReason : null);
  const rows: LimitRow[] = [
    { id: "ram", label: "RAM", unit: "GB", qty: ramQty, min: cfg.minRamGb, max: ramMax, unitPrice: unitRam, subtotal: ramQty * unitRam, included: false, atCap: ramCapReason !== null, capReason: ramCapReason },
    { id: "vcpu", label: "vCPU", unit: "cores", qty: vcpuQty, min: vcpuAt(cfg.minRamGb), max: vcpuMax, unitPrice: 0, subtotal: 0, included: true, atCap: vcpuQty >= vcpuMax && ramCapReason !== null, capReason: scaled(vcpuQty, vcpuMax) },
    { id: "disk", label: "NVMe disk", unit: "GB", qty: diskQty, min: nvmeFor(cfg.minRamGb, cfg), max: diskMax, unitPrice: 0, subtotal: 0, included: true, atCap: diskQty >= diskMax && ramCapReason !== null, capReason: scaled(diskQty, diskMax) },
    { id: "players", label: "Player slots", unit: "players", qty: playersQty, min: maxPlayersForRam(cfg.minRamGb, cfg), max: playersMax, unitPrice: 0, subtotal: 0, included: true, atCap: playersQty >= playersMax && ramCapReason !== null, capReason: scaled(playersQty, playersMax) },
    { id: "backups", label: "Backup slots", unit: "slots", qty: cfg.backupSlotsIncluded, min: cfg.backupSlotsIncluded, max: cfg.backupSlotsIncluded, unitPrice: 0, subtotal: 0, included: true, atCap: false, capReason: null },
    { id: "ports", label: "Dedicated port", unit: "port", qty: cfg.dedicatedPortIncluded ? 1 : 0, min: cfg.dedicatedPortIncluded ? 1 : 0, max: 1, unitPrice: 0, subtotal: 0, included: true, atCap: false, capReason: null },
  ];
  return { rows, monthlyMinor: rows.reduce((a, r) => a + r.subtotal, 0), ramMax, ramCapReason };
}
