import { cn } from "@/lib/utils";

const COLORS: Record<string, string> = {
  RUNNING: "bg-status-online/10 text-status-online border-status-online/25",
  STARTING: "bg-status-info/10 text-status-info border-status-info/25",
  STOPPING: "bg-status-pending/15 text-status-pending border-status-pending/30",
  INSTALLING: "bg-status-info/10 text-status-info border-status-info/25",
  STOPPED: "bg-text-primary/[0.05] text-text-secondary border-text-primary/10",
  CRASHED: "bg-status-offline/15 text-status-offline border-status-offline/30",
  SUSPENDED: "bg-status-pending/15 text-status-pending border-status-pending/30 border-dashed",
  TERMINATED: "bg-text-primary/[0.03] text-text-muted border-text-primary/10",
  ONLINE: "bg-status-online/10 text-status-online border-status-online/25",
  MAINTENANCE: "bg-status-pending/15 text-status-pending border-status-pending/30",
  OFFLINE: "bg-status-offline/15 text-status-offline border-status-offline/30",
  OPEN: "bg-accent-muted text-accent-hover border-accent-primary/30",
  PENDING: "bg-status-pending/15 text-status-pending border-status-pending/30",
  RESOLVED: "bg-text-primary/[0.04] text-text-secondary border-text-primary/10",
  CLOSED: "bg-text-primary/[0.03] text-text-secondary border-text-primary/10",
  ACTIVE: "bg-status-online/10 text-status-online border-status-online/25",
  ADMIN: "bg-status-offline/15 text-status-offline border-status-offline/30",
  STAFF: "bg-text-primary/[0.08] text-text-secondary border-text-primary/15",
  USER: "bg-text-primary/[0.05] text-text-secondary border-text-primary/10",
};

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const pulse = status === "RUNNING" || status === "STARTING" || status === "INSTALLING";
  return (
    <span className={cn("badge border", COLORS[status] ?? COLORS.STOPPED, className)}>
      <span className={cn("h-1.5 w-1.5 rounded-full bg-current", pulse && "animate-pulse motion-reduce:animate-none")} />
      {status.charAt(0) + status.slice(1).toLowerCase()}
    </span>
  );
}
