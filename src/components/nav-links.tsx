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
    <div className={cn(horizontal ? "flex gap-1" : "flex flex-col gap-1")}>
      {items.map((item) => {
        const Icon = ICONS[item.icon];
        const active = item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(item.href + "/");
        return (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              "flex items-center gap-3 whitespace-nowrap rounded-xl px-3 py-2 text-sm font-medium transition",
              active ? "bg-brand/15 text-brand" : "text-zinc-400 hover:bg-white/5 hover:text-white",
            )}
          >
            <Icon className="h-4 w-4" />
            <span className="flex-1">{item.label}</span>
            {!!item.count && <span className="badge bg-accent text-white">{item.count}</span>}
          </Link>
        );
      })}
    </div>
  );
}
