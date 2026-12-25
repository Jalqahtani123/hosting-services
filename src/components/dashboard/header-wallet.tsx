"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Wallet } from "lucide-react";

/** Header wallet chip. Hidden on Overview (its balance pill with Add funds) and on the Wallet page (its balance card), so each screen shows the balance once. */
export function HeaderWallet({ label }: { label: string }) {
  const path = usePathname();
  if (path === "/dashboard" || path === "/dashboard/wallet") return null;
  return (
    <Link href="/dashboard/wallet" className="btn-ghost btn-sm" data-testid="header-wallet">
      <Wallet className="h-3.5 w-3.5 text-text-primary" /> <span className="tabular-nums">{label}</span>
    </Link>
  );
}
