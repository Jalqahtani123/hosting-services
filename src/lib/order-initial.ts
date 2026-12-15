import "server-only";
import { prisma } from "./prisma";
import type { OrderInitial } from "@/components/order/order-wizard";

type SP = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Maps order-page query params (incl. legacy ?plan=slug and ?ram= links) to the configurator's initial state. */
export async function orderInitialFromQuery(sp: SP): Promise<OrderInitial> {
  let ramGb = Number(first(sp.ram));
  const planSlug = first(sp.plan);
  if (!(ramGb > 0) && planSlug) {
    const plan = await prisma.plan.findUnique({ where: { slug: planSlug }, select: { ramGb: true } }).catch(() => null);
    if (plan) ramGb = plan.ramGb;
  }
  return {
    ramGb: Number.isFinite(ramGb) && ramGb > 0 ? Math.floor(ramGb) : undefined,
    software: first(sp.software)?.toUpperCase(),
    version: first(sp.version),
    presetId: first(sp.preset),
    name: first(sp.name)?.slice(0, 40),
  };
}

export function queryString(sp: SP): string {
  return new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : Array.isArray(v) ? v.map((x) => [k, x]) : []))).toString();
}
