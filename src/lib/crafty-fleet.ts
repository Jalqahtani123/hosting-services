/** Pure grouping of the live Crafty fleet into customer-dedicated vs owner/network servers (unit-tested). */
import type { CraftyServer } from "./crafty-parse";
import { isCustomerPort, type PortPool } from "./ports";
import { formatMoney } from "./money";

export type SiteServerRow = {
  id: string;
  name: string;
  craftyId: string | null;
  port: number | null;
  monthlyPrice: number;
  ramGb: number;
  cpuCores?: number;
  vcpuCount?: number | null;
  expiresAt: Date | string | null;
  staffOnly: boolean;
  isExternal?: boolean;
  ownerName: string | null;
  ownerEmail: string;
};

export type FleetSplit = {
  customer: { crafty: CraftyServer; site: SiteServerRow | null }[];
  owner: CraftyServer[];
};

/** A Crafty server is a customer server when a website row points at it (craftyId) or it sits in the customer port pool. */
export function splitCraftyFleet(servers: CraftyServer[], rows: SiteServerRow[], pool: PortPool): FleetSplit {
  const byCrafty = new Map(rows.filter((r) => r.craftyId).map((r) => [r.craftyId!, r]));
  const byPort = new Map(rows.filter((r) => r.port && isCustomerPort(r.port, pool)).map((r) => [r.port!, r]));
  const customer: FleetSplit["customer"] = [];
  const owner: CraftyServer[] = [];
  for (const c of servers) {
    const site = byCrafty.get(c.id) ?? (c.port ? byPort.get(c.port) : undefined) ?? null;
    if (site && !site.staffOnly) customer.push({ crafty: c, site });
    else if (c.port && isCustomerPort(c.port, pool)) customer.push({ crafty: c, site });
    else owner.push(c);
  }
  return { customer, owner };
}

/** "6 GB • 30 QAR/mo" */
export function planLabel(ramGb: number, monthlyPrice: number, currency: string): string {
  return `${ramGb} GB • ${monthlyPrice > 0 ? `${formatMoney(monthlyPrice, currency)}/mo` : "not billed"}`;
}
