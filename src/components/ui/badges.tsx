import { cn } from "@/lib/utils";

/** Semantic badge set — one consistent colour per meaning across cards, headers and admin tables. */
export type SemanticBadgeKind = "OWNER" | "STAFF" | "ACTIVE" | "GRACE" | "SUSPENDED" | "DNS_LIVE" | "POOL" | "CRAFTY";

const BADGES: Record<SemanticBadgeKind, { label: string; cls: string; title: string }> = {
  OWNER: { label: "OWNER", cls: "border-amber-400/40 bg-amber-400/10 text-amber-300", title: "You own this server" },
  STAFF: { label: "STAFF", cls: "border-violet-400/40 bg-violet-400/10 text-violet-300", title: "You are viewing this as staff" },
  ACTIVE: { label: "ACTIVE", cls: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300", title: "Paid and running normally" },
  GRACE: { label: "GRACE", cls: "border-red-500/40 bg-red-500/10 text-red-300", title: "Payment overdue — renew before the grace period ends" },
  SUSPENDED: { label: "SUSPENDED", cls: "border-orange-500/40 bg-orange-500/10 text-orange-300", title: "Switched off by an administrator" },
  DNS_LIVE: { label: "DNS LIVE", cls: "border-sky-500/30 bg-sky-500/10 text-sky-300", title: "Your subdomain is live (A + SRV records)" },
  POOL: { label: "25600+ POOL", cls: "border-cyan-500/30 bg-cyan-500/10 text-cyan-300", title: "Hosted in the customer port pool (25600 and above)" },
  CRAFTY: { label: "CRAFTY MANAGED", cls: "border-fuchsia-500/30 bg-fuchsia-500/10 text-fuchsia-300", title: "Managed by Crafty (staff only)" },
};

export function SemanticBadge({ kind, className }: { kind: SemanticBadgeKind; className?: string }) {
  const b = BADGES[kind];
  return (
    <span data-testid={`badge-${kind.toLowerCase().replace("_", "-")}`} title={b.title} className={cn("badge whitespace-nowrap border text-[10px] font-bold tracking-wide", b.cls, className)}>
      {b.label}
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
