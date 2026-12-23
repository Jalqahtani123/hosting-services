"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Wallet } from "lucide-react";

/** Header wallet chip — hidden on the Overview route, where the wallet widget already shows the balance (one balance on screen). */
export function HeaderWallet({ label }: { label: string }) {
  const path = usePathname();
  if (path === "/dashboard") return null;
  return (
    <Link href="/dashboard/wallet" className="btn-ghost btn-sm" data-testid="header-wallet">
      <Wallet className="h-3.5 w-3.5 text-text-primary" /> <span className="tabular-nums">{label}</span>
    </Link>
  );
}
