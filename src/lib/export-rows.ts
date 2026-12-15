import { minorToDecimal } from "./csv-export";

export const txHeaders = (currency: string) => ["date", "user email", "type", `amount ${currency}`, `balance after ${currency}`, "note", "server"];

export function txRow(t: { createdAt: Date; type: string; amount: number; balanceAfter: number; note: string | null; user: { email: string }; server: { name: string } | null }): unknown[] {
  return [t.createdAt, t.user.email, t.type, minorToDecimal(t.amount), minorToDecimal(t.balanceAfter), t.note ?? "", t.server?.name ?? ""];
}

export const serverHeaders = (currency: string) => ["name", "owner email", "status", "billing state", "RAM GB", "vCPU", "NVMe GB", `monthly ${currency}`, "port", "bedrock port", "subdomain", "node", "expires"];

export function serverRow(s: {
  name: string; status: string; billingState: string; ramGb: number; cpuCores: number; storageGb: number; monthlyPrice: number; port: number | null; bedrockPort: number | null;
  subdomain: string | null; expiresAt: Date | null; owner: { email: string }; node: { name: string } | null;
}): unknown[] {
  return [s.name, s.owner.email, s.status, s.billingState, s.ramGb, s.cpuCores, s.storageGb, minorToDecimal(s.monthlyPrice), s.port ?? "", s.bedrockPort ?? "", s.subdomain ?? "", s.node?.name ?? "", s.expiresAt ?? ""];
}

/** Parses an optional YYYY-MM-DD query value; invalid → null. `endOfDay` makes `to` inclusive. */
export function parseDateParam(v: string | null, endOfDay = false): Date | null {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}
