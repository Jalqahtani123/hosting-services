"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { deployForbidden, normalizeCustomerQuery, toCustomerHit, CUSTOMER_SEARCH_LIMIT, type CustomerHit, type DeployInput } from "@/lib/admin-deploy";
import { deployServerForCustomer } from "@/lib/admin-deploy-service";
import { fail, ok, safe, type ActionResult } from "@/lib/action";

/** ADMIN only. Debounced picker search by email or name: at most 8 rows, whitelisted fields only. */
export async function searchDeployCustomers(query: string): Promise<ActionResult<CustomerHit[]>> {
  return safe(async () => {
    const forbidden = deployForbidden((await requireUser()).role);
    if (forbidden) return fail(forbidden.error);
    const q = normalizeCustomerQuery(query);
    if (!q) return ok([]);
    const rows = await prisma.user.findMany({
      where: { OR: [{ email: { contains: q, mode: "insensitive" } }, { name: { contains: q, mode: "insensitive" } }] },
      select: { id: true, name: true, email: true, walletBalance: true },
      orderBy: { createdAt: "desc" },
      take: CUSTOMER_SEARCH_LIMIT,
    });
    return ok(rows.map(toCustomerHit));
  });
}

export async function deployServerForCustomerAction(input: DeployInput): Promise<ActionResult<{ serverId: string }>> {
  return safe(async () => {
    const actor = await requireUser();
    const r = await deployServerForCustomer(actor, input);
    if (!r.ok) return fail(r.error);
    revalidatePath("/admin/servers");
    revalidatePath("/admin");
    return ok(r.data, "Server deployed and installing");
  });
}
