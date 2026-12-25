"use client";

import { cn } from "@/lib/utils";
import { useT } from "@/components/i18n-provider";
import { DICT } from "@/lib/i18n-dict";

/** Semantic badge set — one consistent colour per meaning across cards, headers and admin tables. */
export type SemanticBadgeKind = "OWNER" | "STAFF" | "ACTIVE" | "GRACE" | "SUSPENDED" | "DNS_LIVE" | "POOL" | "CRAFTY";

const BADGES: Record<SemanticBadgeKind, { label: string; cls: string; title: string }> = {
  OWNER: { label: "OWNER", cls: "border-status-pending/40 bg-status-pending/10 text-status-pending", title: "You own this server" },
  STAFF: { label: "STAFF", cls: "border-text-primary/15 bg-text-primary/[0.08] text-text-secondary", title: "You are viewing this as staff" },
  ACTIVE: { label: "ACTIVE", cls: "border-status-online/25 bg-status-online/10 text-status-online", title: "Paid and running normally" },
  GRACE: { label: "GRACE", cls: "border-status-offline/40 bg-status-offline/10 text-status-offline", title: "Payment overdue, renew before the grace period ends" },
  SUSPENDED: { label: "SUSPENDED", cls: "border-dashed border-status-pending/40 bg-status-pending/10 text-status-pending", title: "Switched off by an administrator" },
  DNS_LIVE: { label: "DNS LIVE", cls: "border-text-primary/15 bg-text-primary/[0.08] text-text-secondary", title: "Your subdomain is live (A + SRV records)" },
  POOL: { label: "25600+ POOL", cls: "border-text-primary/15 bg-text-primary/[0.08] text-text-secondary", title: "Hosted in the customer port pool (25600 and above)" },
  CRAFTY: { label: "CRAFTY MANAGED", cls: "border-text-primary/15 bg-text-primary/[0.08] text-text-secondary", title: "Managed by Crafty (staff only)" },
};

export function SemanticBadge({ kind, className }: { kind: SemanticBadgeKind; className?: string }) {
  const { t } = useT();
  const b = BADGES[kind];
  const label = DICT[`badge.${kind}.label`] ? t(`badge.${kind}.label`) : b.label;
  const title = DICT[`badge.${kind}.title`] ? t(`badge.${kind}.title`) : b.title;
  return (
    <span data-testid={`badge-${kind.toLowerCase().replace("_", "-")}`} title={title} className={cn("badge whitespace-nowrap border text-[10px] font-semibold tracking-wide", b.cls, className)}>
      {label}
    </span>
  );
}

export type BadgeSource = {
  billingState?: string;
  status?: string;
  dnsStatus?: string | null;
  subdomain?: string | null;
  port?: number | null;
  provisioner?: string;
  isOwner?: boolean;
  isStaffViewer?: boolean;
};

/** Pure: which badges a server shows. CRAFTY MANAGED is only ever returned to staff viewers. */
export function serverBadgeKinds(s: BadgeSource, poolStart = 25600): SemanticBadgeKind[] {
  const out: SemanticBadgeKind[] = [];
  if (s.isOwner) out.push("OWNER");
  if (s.isStaffViewer && !s.isOwner) out.push("STAFF");
  if (s.status === "SUSPENDED") out.push("SUSPENDED");
  else if (s.billingState === "GRACE_PERIOD") out.push("GRACE");
  else out.push("ACTIVE");
  if (s.subdomain && s.dnsStatus === "ACTIVE") out.push("DNS_LIVE");
  if (typeof s.port === "number" && s.port >= poolStart && s.port < poolStart + 100) out.push("POOL");
  if (s.isStaffViewer && s.provisioner === "CRAFTY") out.push("CRAFTY");
  return out;
}

export function ServerBadges({ source, className }: { source: BadgeSource; className?: string }) {
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1", className)}>
      {serverBadgeKinds(source).map((k) => (
        <SemanticBadge key={k} kind={k} />
      ))}
    </span>
  );
}
