import "server-only";
import { headers } from "next/headers";
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { clientIp } from "./client-ip";

export type AuditAction =
  | "user.update"
  | "user.role"
  | "user.status"
  | "user.password_reset"
  | "user.password_reset_link"
  | "user.register"
  | "wallet.credit"
  | "wallet.debit"
  | "wallet.topup_ticket_credit"
  | "wallet.topup_audit_credit"
  | "wallet.topup_manual"
  | "server.create"
  | "server.import"
  | "server.reassign"
  | "server.migrate"
  | "server.suspend"
  | "server.unsuspend"
  | "server.terminate"
  | "server.update"
  | "server.renew"
  | "capacity.update"
  | "settings.update"
  | "appearance.update"
  | "plan.update"
  | "addon.update"
  | "preset.update"
  | "node.update"
  | "promo.update"
  | "ticket.update"
  | "ticket.world_backup"
  | "billing.update"
  | "user.limits"
  | "server.grace"
  | "server.delete_unpaid"
  | "server.link_crafty"
  | "server.staff_only"
  | "server.tool"
  | "crafty.power"
  | "waitlist.update"
  | "world.archive"
  | "ADMIN_PURGED_DEMO_DATA"
  | "ADMIN_DISABLED_DEMO_MODE"
  | "ADMIN_ENABLED_DEMO_MODE"
  | "staff.create"
  | "staff.permissions"
  | "staff.status"
  | "network.update"
  | "plan_config.update"
  | "package.create"
  | "package.update"
  | "package.delete"
  | "package.reorder"
  | "server.port_change"
  | "dns.repair"
  | "PLAYER_INVENTORY_EDITED"
  | "crafty.provision"
  | "server.bulk"
  | "server.subdomain"
  | "ADMIN_DELETED_USER"
  | "ADMIN_DELETED_SERVER_RECORD"
  | "server.archive"
  | "server.restore"
  | "server.purge"
  | "server.download"
  | "server.trial_create"
  | "server.trial_expire"
  | "server.trial_convert"
  | "server.show_on_status"
  | "server.admin_deploy"
  | "account.deletion_requested"
  | "account.deletion_approved"
  | "account.deletion_declined"
  | "account.deletion_cancelled"
  | "wallet.topup_requested"
  | "wallet.topup_approved"
  | "wallet.topup_rejected"
  | "wallet.admin_credit"
  | "wallet.admin_debit"
  | "wallet.transfer";

export async function audit(
  actorId: string | null | undefined,
  action: AuditAction,
  target?: { type: string; id: string } | null,
  details?: Prisma.InputJsonValue,
  db: Prisma.TransactionClient | typeof prisma = prisma,
) {
  let ip: string | null = null;
  try {
    const h = await headers();
    ip = clientIp(h);
  } catch {
    // called outside a request scope (scheduler)
  }
  await db.auditLog.create({
    data: { actorId: actorId ?? null, action, targetType: target?.type, targetId: target?.id, details, ip },
  });
}
