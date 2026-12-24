import { LogOut } from "lucide-react";
import { logout } from "@/actions/auth";
import { cn } from "@/lib/utils";

/** One sign-out control for every shell: posts the `logout` server action, which clears the session and lands on /login. */
export function SignOutButton({ variant = "icon", className }: { variant?: "icon" | "row" | "tab"; className?: string }) {
  const styles = {
    icon: "rounded-lg p-2 text-text-secondary hover:bg-text-primary/10 hover:text-text-primary",
    row: "flex w-full items-center gap-2 px-5 py-3 text-left text-sm text-text-secondary hover:text-text-primary",
    tab: "tab-pill",
  } as const;
  return (
    <form action={logout} className={variant === "row" ? "border-t border-border-subtle" : "contents"}>
      <button type="submit" className={cn(styles[variant], className)} title="Sign out" aria-label="Sign out" data-testid="sign-out">
        <LogOut className="h-4 w-4" />
        {variant !== "icon" && <span>Sign out</span>}
      </button>
    </form>
  );
}
