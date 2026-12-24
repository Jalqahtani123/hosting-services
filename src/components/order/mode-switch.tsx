import Link from "next/link";
import { cn } from "@/lib/utils";
import { translate, type Lang } from "@/lib/i18n-dict";

/** One segmented switch shared by /plans and /configure so both pages keep the same layout. */
export function ModeSwitch({ active, lang = "en", showPlans = true, showCustom = true }: { active: "plans" | "custom"; lang?: Lang; showPlans?: boolean; showCustom?: boolean }) {
  const items = [
    { id: "plans" as const, href: "/plans", label: translate(lang, "mode.plans"), show: showPlans },
    { id: "custom" as const, href: "/configure", label: translate(lang, "mode.custom"), show: showCustom },
  ].filter((i) => i.show);
  if (items.length < 2) return null;
  return (
    <nav aria-label={translate(lang, "mode.aria")} data-testid="mode-switch" className="mb-6 inline-grid w-full auto-cols-fr grid-flow-col gap-1 rounded-xl border border-amber-300/15 bg-surface p-1 sm:w-auto">
      {items.map((i) => (
        <Link
          key={i.id}
          href={i.href}
          aria-current={active === i.id ? "page" : undefined}
          className={cn("flex min-h-11 items-center justify-center whitespace-nowrap rounded-lg px-4 text-sm font-semibold transition sm:px-6", active === i.id ? "border border-amber-300/30 bg-amber-400/[0.14] text-amber-50" : "border border-transparent text-zinc-400 hover:bg-amber-400/[0.08] hover:text-amber-100")}
        >
          {i.label}
        </Link>
      ))}
    </nav>
  );
}
