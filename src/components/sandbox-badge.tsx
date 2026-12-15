import { FlaskConical } from "lucide-react";
import { cn } from "@/lib/utils";

/** Shown wherever money moves while test keys or DEMO_MODE are active. */
export function SandboxBadge({ className }: { className?: string }) {
  return (
    <span data-testid="sandbox-badge" className={cn("badge bg-amber-500/15 text-amber-300", className)} title="Payments run against test gateways. No real money is charged.">
      <FlaskConical className="h-3 w-3" /> Sandbox / Demo Mode — Test Payments Active
    </span>
  );
}
