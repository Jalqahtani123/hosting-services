import { cn } from "@/lib/utils";

const COLORS: Record<string, string> = {
  RUNNING: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  STARTING: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  STOPPING: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  INSTALLING: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  STOPPED: "bg-zinc-500/15 text-zinc-300 border-zinc-500/30",
  CRASHED: "bg-red-500/15 text-red-300 border-red-500/30",
  SUSPENDED: "bg-orange-500/15 text-orange-300 border-orange-500/30",
  TERMINATED: "bg-zinc-800 text-zinc-500 border-zinc-700",
  ONLINE: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  MAINTENANCE: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  OFFLINE: "bg-red-500/15 text-red-300 border-red-500/30",
  OPEN: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  PENDING: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  RESOLVED: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  CLOSED: "bg-zinc-500/15 text-zinc-400 border-zinc-500/30",
  ACTIVE: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  ADMIN: "bg-red-500/15 text-red-300 border-red-500/30",
  STAFF: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  USER: "bg-zinc-500/15 text-zinc-300 border-zinc-500/30",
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
