"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard, Rocket, Wallet, LifeBuoy, UserCog, Shield, Gauge, Layers, Server, Boxes, Users, Settings2, Ticket, Palette, ScrollText, Radar, Network, Cable, SlidersHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";

const ICONS = { LayoutDashboard, Rocket, Wallet, LifeBuoy, UserCog, Shield, Gauge, Layers, Server, Boxes, Users, Settings2, Ticket, Palette, ScrollText, Radar, Network, Cable, SlidersHorizontal };

export type NavItem = { href: string; label: string; icon: keyof typeof ICONS; exact?: boolean; count?: number };

export function NavLinks({ items, horizontal }: { items: NavItem[]; horizontal?: boolean }) {
  const pathname = usePathname();
  return (
    <div className={cn(horizontal ? "contents" : "flex flex-col gap-0.5")}>
      {items.map((item) => {
        const Icon = ICONS[item.icon];
        const active = item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(item.href + "/");
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            data-active={active}
            className={cn(
              horizontal
                ? "tab-pill"
                : cn("flex items-center gap-3 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition-colors duration-150", active ? "bg-text-primary/[0.09] text-text-primary" : "text-text-secondary hover:bg-text-primary/[0.05] hover:text-text-primary"),
            )}
          >
            <Icon className={cn("h-4 w-4 shrink-0", !horizontal && (active ? "text-text-primary" : "text-text-muted"))} />
            <span className={cn(!horizontal && "flex-1")}>{item.label}</span>
            {!!item.count && <span className="badge num bg-text-primary/[0.10] text-text-primary">{item.count}</span>}
          </Link>
        );
      })}
    </div>
  );
}
