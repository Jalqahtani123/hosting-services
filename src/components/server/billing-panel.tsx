"use client";

import { useEffect, useState } from "react";
import { CalendarCheck, Copy, Globe2, RefreshCcw } from "lucide-react";
import { Toggle } from "@/components/ui/primitives";
import { useAction } from "@/components/ui/use-action";
import { listFreeCustomerPorts, switchServerPort } from "@/actions/network";
import { changeSubdomain, renameServer, renewServer, setAutoRenew } from "@/actions/server";
import { saveServerAsTemplate, setListing } from "@/actions/advanced";
import { UpgradeWizard } from "../panel/upgrade-wizard";
import { formatMoney } from "@/lib/money";
import { dateTime } from "@/lib/utils";
import type { CtrlServer } from "./types";

export function BillingPanel({ server, currency, walletBalance, domainSuffix, canSettings, canBilling, isStaff = false }: { server: CtrlServer; currency: string; walletBalance: number; domainSuffix: string; canSettings: boolean; canBilling: boolean; isStaff?: boolean }) {
  const { run, pending } = useAction();
  const [name, setName] = useState(server.name);
  const [sub, setSub] = useState(server.subdomain ?? "");
  const [listed, setListed] = useState(server.listed);
  const [autoRenew, setAutoRenewLocal] = useState(server.autoRenew);
  const [blurb, setBlurb] = useState(server.listingBlurb ?? "");
  const [portOptions, setPortOptions] = useState<number[]>([]);
  const [newPort, setNewPort] = useState("");
  const switchable = canSettings && server.port !== null && !server.isExternal && server.provisioner !== "EXTERNAL";
  useEffect(() => {
    if (!switchable) return;
    let alive = true;
    void listFreeCustomerPorts(server.id).then((r) => {
      if (!alive || !r.ok || !r.data) return;
      setPortOptions(r.data.ports);
      setNewPort((cur) => (r.data!.ports.includes(Number(cur)) ? cur : String(r.data!.ports[0] ?? "")));
    });
    return () => {
      alive = false;
    };
  }, [switchable, server.id, server.port]);
  const daysLeft = server.expiresAt ? Math.ceil((new Date(server.expiresAt).getTime() - Date.now()) / 86_400_000) : null;
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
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
              <Toggle
                checked={autoRenew}
                onChange={async (v) => {
                  setAutoRenewLocal(v); // optimistic — flip now, roll back if the server says no
                  const r = await run(() => setAutoRenew(server.id, v));
                  if (!r.ok) setAutoRenewLocal(!v);
                }}
                label="Auto-renew from wallet balance"
              />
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
            <input className="input min-w-0" value={name} onChange={(e) => setName(e.target.value)} aria-label="Server name" />
            <button className="btn-ghost">Rename</button>
          </form>
          {server.subdomain && (
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void run(() => changeSubdomain(server.id, sub)); }}>
              <div className="flex min-w-0 flex-1 items-center overflow-hidden rounded-xl border border-white/10 bg-zinc-950/70">
                <input className="min-w-0 flex-1 bg-transparent px-3 py-2 font-mono text-sm outline-none" value={sub} onChange={(e) => setSub(e.target.value.toLowerCase())} aria-label="Subdomain" />
                <span className="shrink-0 pe-3 font-mono text-sm text-zinc-500">.{domainSuffix}</span>
              </div>
              <button className="btn-ghost">Change</button>
            </form>
          )}
          {switchable && (
            <form
              className="space-y-2 rounded-xl border border-white/10 p-3"
              data-testid="port-switcher"
              onSubmit={(e) => {
                e.preventDefault();
                if (newPort) void run(() => switchServerPort(server.id, Number(newPort)));
              }}
            >
              <div className="flex items-center justify-between text-sm">
                <span className="text-zinc-400">Server port</span>
                <span className="font-mono text-white" data-testid="current-port">{server.port}</span>
              </div>
              <div className="flex gap-2">
                <select className="input min-w-0 flex-1 font-mono" value={newPort} onChange={(e) => setNewPort(e.target.value)} aria-label="New port" data-testid="port-select" disabled={!portOptions.length}>
                  {!portOptions.length && <option value="">No free ports</option>}
                  {portOptions.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
                <button className="btn-ghost" data-testid="port-apply" disabled={pending || !newPort}>Apply</button>
              </div>
              <p className="text-xs text-zinc-500">Changing the port updates your Bedrock port and DNS records. Restart the server to apply.</p>
            </form>
          )}
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <dt className="text-zinc-400">Resources</dt><dd className="text-white">{server.ramGb} GB · {server.cpuCores} vCPU · {server.storageGb} GB</dd>
            <dt className="text-zinc-400">Databases</dt><dd className="text-white">{server.databases}</dd>
            <dt className="text-zinc-400">Node</dt><dd className="text-white">{server.nodeFlag} {server.nodeName ?? "External"}</dd>
            <dt className="text-zinc-400">Backend</dt><dd className="text-white">{server.provisioner === "MANAGED" ? "Managed" : server.provisioner}</dd>
            <dt className="text-zinc-400">Owner</dt><dd className="text-white">{server.ownerEmail}</dd>
          </dl>
        </div>
      )}
      {canBilling && !server.isExternal && server.monthlyPrice > 0 && server.billingState === "ACTIVE" && (
        <div className="lg:col-span-2">
          <UpgradeWizard serverId={server.id} ramGb={server.ramGb} cpuCores={server.cpuCores} currency={currency} />
        </div>
      )}
      {canSettings && (
        <div className="card card-pad space-y-3" data-testid="directory-optin">
          <h3 className="flex items-center gap-2 text-lg font-bold text-white"><Globe2 className="h-5 w-5 text-brand" /> Public server directory</h3>
          <p className="text-sm text-zinc-400">Show this server on our public <a href="/servers" className="text-brand hover:underline">/servers</a> list so new players can find it. Only the name, address, player count and your blurb are shown.</p>
          <Toggle checked={listed} onChange={setListed} label="List my server publicly" />
          <input className="input" value={blurb} maxLength={140} onChange={(e) => setBlurb(e.target.value)} placeholder="Short description — e.g. Friendly Lifesteal SMP, Arabic & English" aria-label="Directory description" />
          <button className="btn-ghost btn-sm" disabled={pending} onClick={() => run(() => setListing(server.id, listed, blurb))}>Save listing</button>
        </div>
      )}
      {isStaff && (
        <div className="card card-pad space-y-3">
          <h3 className="flex items-center gap-2 text-lg font-bold text-white"><Copy className="h-5 w-5 text-brand" /> Staff: clone as template</h3>
          <p className="text-sm text-zinc-400">Turn this server&apos;s software, version, Java, plugins list and key settings into a store preset (saved hidden — activate it in the Preset builder).</p>
          <button
            className="btn-ghost btn-sm"
            data-testid="save-template"
            disabled={pending}
            onClick={() => {
              const n = prompt("Template name", `${server.name} template`);
              if (n) void run(() => saveServerAsTemplate(server.id, n), { refresh: false });
            }}
          >
            Save as template
          </button>
        </div>
      )}
    </div>
  );
}
