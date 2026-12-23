import { cn } from "@/lib/utils";

const COLORS: Record<string, string> = {
  RUNNING: "bg-emerald-500/10 text-emerald-300 border-emerald-500/25",
  STARTING: "bg-sky-400/10 text-sky-300 border-sky-400/25",
  STOPPING: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  INSTALLING: "bg-sky-400/10 text-sky-300 border-sky-400/25",
  STOPPED: "bg-white/[0.05] text-white/58 border-white/10",
  CRASHED: "bg-red-500/15 text-red-300 border-red-500/30",
  SUSPENDED: "bg-orange-500/15 text-orange-300 border-orange-500/30",
  TERMINATED: "bg-white/[0.03] text-white/50 border-white/10",
  ONLINE: "bg-emerald-500/10 text-emerald-300 border-emerald-500/25",
  MAINTENANCE: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  OFFLINE: "bg-red-500/15 text-red-300 border-red-500/30",
  OPEN: "bg-accent-muted text-accent-hover border-accent-primary/30",
  PENDING: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  RESOLVED: "bg-white/[0.04] text-white/60 border-white/10",
  CLOSED: "bg-white/[0.03] text-white/60 border-white/10",
  ACTIVE: "bg-emerald-500/10 text-emerald-300 border-emerald-500/25",
  ADMIN: "bg-red-500/15 text-red-300 border-red-500/30",
  STAFF: "bg-white/[0.08] text-zinc-300 border-white/15",
  USER: "bg-white/[0.05] text-white/58 border-white/10",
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
