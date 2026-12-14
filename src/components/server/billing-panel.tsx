"use client";

import { useState } from "react";
import { CalendarCheck, RefreshCcw } from "lucide-react";
import { Toggle } from "@/components/ui/primitives";
import { useAction } from "@/components/ui/use-action";
import { changeSubdomain, renameServer, renewServer, setAutoRenew } from "@/actions/server";
import { formatMoney } from "@/lib/money";
import { dateTime } from "@/lib/utils";
import type { CtrlServer } from "./types";

export function BillingPanel({ server, currency, walletBalance, domainSuffix, canSettings, canBilling }: { server: CtrlServer; currency: string; walletBalance: number; domainSuffix: string; canSettings: boolean; canBilling: boolean }) {
  const { run, pending } = useAction();
  const [name, setName] = useState(server.name);
  const [sub, setSub] = useState(server.subdomain ?? "");
  const daysLeft = server.expiresAt ? Math.ceil((new Date(server.expiresAt).getTime() - Date.now()) / 86_400_000) : null;
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {canBilling && (
        <div className="card card-pad space-y-4">
          <h3 className="flex items-center gap-2 text-lg font-bold text-white"><CalendarCheck className="h-5 w-5 text-brand" /> Billing</h3>
          {server.isExternal || server.monthlyPrice === 0 ? (
            <p className="text-sm text-zinc-400">This server is not billed through the wallet.</p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-xl bg-white/5 p-3"><div className="text-xs text-zinc-400">Monthly price</div><div className="text-xl font-bold text-white">{formatMoney(server.monthlyPrice, currency)}</div></div>
                <div className="rounded-xl bg-white/5 p-3"><div className="text-xs text-zinc-400">Renews / expires</div><div className="font-semibold text-white">{dateTime(server.expiresAt)}</div><div className={daysLeft !== null && daysLeft < 4 ? "text-xs text-amber-400" : "text-xs text-zinc-500"}>{daysLeft !== null ? `${daysLeft} day(s) left` : ""}</div></div>
              </div>
              <Toggle checked={server.autoRenew} onChange={(v) => run(() => setAutoRenew(server.id, v))} label="Auto-renew from wallet balance" />
              <div className="flex items-center justify-between rounded-xl border border-white/10 p-3 text-sm">
                <span className="text-zinc-300">Wallet: <span className="font-mono text-white">{formatMoney(walletBalance, currency)}</span></span>
                <button className="btn-primary btn-sm" disabled={pending || walletBalance < server.monthlyPrice} onClick={() => confirm(`Renew for 30 days for ${formatMoney(server.monthlyPrice, currency)}?`) && run(() => renewServer(server.id))}>
                  <RefreshCcw className="h-3.5 w-3.5" /> Renew 30 days
                </button>
              </div>
              {walletBalance < server.monthlyPrice && <p className="text-xs text-amber-400">Top up your wallet to renew. Servers that can&apos;t be renewed are suspended (files are kept).</p>}
            </>
          )}
        </div>
      )}
      {canSettings && (
        <div className="card card-pad space-y-4">
          <h3 className="text-lg font-bold text-white">General</h3>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void run(() => renameServer(server.id, name)); }}>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} aria-label="Server name" />
            <button className="btn-ghost">Rename</button>
          </form>
          {server.subdomain && (
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void run(() => changeSubdomain(server.id, sub)); }}>
              <div className="flex flex-1 items-center overflow-hidden rounded-xl border border-white/10 bg-zinc-950/70">
                <input className="flex-1 bg-transparent px-3 py-2 font-mono text-sm outline-none" value={sub} onChange={(e) => setSub(e.target.value.toLowerCase())} aria-label="Subdomain" />
                <span className="px-3 font-mono text-sm text-zinc-500">.{domainSuffix}</span>
              </div>
              <button className="btn-ghost">Change</button>
            </form>
          )}
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <dt className="text-zinc-400">Resources</dt><dd className="text-white">{server.ramGb} GB · {server.cpuCores} vCPU · {server.storageGb} GB</dd>
            <dt className="text-zinc-400">Databases</dt><dd className="text-white">{server.databases}</dd>
            <dt className="text-zinc-400">Node</dt><dd className="text-white">{server.nodeFlag} {server.nodeName ?? "External"}</dd>
            <dt className="text-zinc-400">Backend</dt><dd className="text-white">{server.provisioner}</dd>
            <dt className="text-zinc-400">Owner</dt><dd className="text-white">{server.ownerEmail}</dd>
          </dl>
          <p className="text-xs text-zinc-500">Need more resources? Open a support ticket to upgrade.</p>
        </div>
      )}
    </div>
  );
}
