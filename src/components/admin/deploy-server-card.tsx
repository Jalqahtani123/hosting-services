"use client";

import { useEffect, useMemo, useState } from "react";
import { Rocket, Search, TriangleAlert } from "lucide-react";
import { Field } from "@/components/ui/primitives";
import { useAction } from "@/components/ui/use-action";
import { deployServerForCustomerAction, searchDeployCustomers } from "@/actions/admin/deploy";
import { BILLING_MODES, BILLING_MODE_HINT, BILLING_MODE_LABEL, PROXY_WARNING, adminRamMax, fundsShortfall, resolveDeploySpec, type BillingMode, type CustomerHit } from "@/lib/admin-deploy";
import { SOFTWARE_INFO } from "@/lib/minecraft";
import { SOFTWARE_CARDS, versionsForKey } from "@/lib/plan-software";
import { PROXY_SOFTWARE_KEYS, type PlanConfig, type SoftwareKey } from "@/lib/plan-config";
import type { StorePackage } from "@/lib/packages";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

const NUM = (v: string) => (v.trim() === "" ? NaN : Number(v));
const label = (k: SoftwareKey) => (SOFTWARE_CARDS[k].bedrockEnabled ? "Paper + Geyser (Bedrock crossplay)" : SOFTWARE_INFO[SOFTWARE_CARDS[k].software].label);

export function DeployServerCard({ packages, cfg, currency }: { packages: StorePackage[]; cfg: PlanConfig; currency: string }) {
  const { run, pending } = useAction();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<CustomerHit[]>([]);
  const [customer, setCustomer] = useState<CustomerHit | null>(null);
  const [f, setF] = useState({ name: "", planId: "", ramGb: String(cfg.minRamGb), vcpu: "2", diskGb: "20", software: (cfg.allowedSoftware[0] ?? "PAPER") as SoftwareKey, version: "", billingMode: "CHARGE_WALLET" as BillingMode, subdomain: "", note: "" });

  const versions = versionsForKey(f.software);
  const version = versions.includes(f.version) ? f.version : versions[0] ?? "";
  const quote = useMemo(() => resolveDeploySpec({ planId: f.planId || null, ramGb: NUM(f.ramGb), vcpu: NUM(f.vcpu), diskGb: NUM(f.diskGb) }, packages, cfg), [f.planId, f.ramGb, f.vcpu, f.diskGb, packages, cfg]);
  const price = quote.ok ? quote.spec.monthlyMinor : null;
  const charge = f.billingMode === "CHARGE_WALLET" ? price ?? 0 : 0;
  const short = customer && f.billingMode === "CHARGE_WALLET" ? fundsShortfall(customer.walletMinor, charge) : 0;
  const proxy = PROXY_SOFTWARE_KEYS.includes(f.software);

  useEffect(() => {
    if (customer || q.trim().length < 2) {
      setHits([]);
      return;
    }
    let alive = true;
    const t = setTimeout(() => void searchDeployCustomers(q).then((r) => alive && setHits(r.ok ? r.data ?? [] : [])), 250);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [q, customer]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!customer) return;
    const r = await run(() =>
      deployServerForCustomerAction({
        ownerId: customer.id,
        name: f.name,
        planId: f.planId || null,
        ...(f.planId ? {} : { ramGb: NUM(f.ramGb), vcpu: NUM(f.vcpu), diskGb: NUM(f.diskGb) }),
        software: f.software,
        version,
        billingMode: f.billingMode,
        subdomain: f.subdomain.trim() || undefined,
        note: f.note.trim() || undefined,
      }),
    );
    if (r.ok) {
      setCustomer(null);
      setQ("");
      setF((p) => ({ ...p, name: "", subdomain: "", note: "" }));
    }
  }

  return (
    <form onSubmit={submit} className="glass-panel mb-6 space-y-4 p-4 sm:p-5" data-testid="deploy-card" aria-labelledby="deploy-title">
      <div className="flex items-center gap-2">
        <Rocket className="h-4 w-4 text-brand" aria-hidden />
        <h2 id="deploy-title" className="font-semibold text-text-primary">Deploy server for customer</h2>
      </div>

      <div>
        <span className="label">Customer</span>
        {customer ? (
          <div className="flex min-h-11 items-center justify-between gap-2 text-sm">
            <span className="min-w-0 truncate text-text-primary">{customer.name ?? customer.email} <span className="text-text-secondary">{customer.email}</span> <span className="tabular-nums text-text-secondary">· {formatMoney(customer.walletMinor, currency)}</span></span>
            <button type="button" className="btn-ghost btn-sm min-h-11" onClick={() => setCustomer(null)}>Change</button>
          </div>
        ) : (
          <div>
            <div className="relative">
              <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary" aria-hidden />
              <input className="input ps-9" placeholder="Search by email or name" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search customer" autoComplete="off" data-testid="deploy-search" />
            </div>
            {hits.length > 0 && (
              <ul className="mt-2 divide-y divide-border-subtle rounded-xl border border-border-subtle" data-testid="deploy-hits">
                {hits.map((h) => (
                  <li key={h.id}>
                    <button type="button" className="flex min-h-11 w-full min-w-0 items-center justify-between gap-2 px-3 text-start text-sm hover:bg-bg-elevated" onClick={() => setCustomer(h)}>
                      <span className="truncate text-text-primary">{h.name ?? h.email}</span>
                      <span className="truncate text-xs text-text-secondary">{h.email}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Server name"><input className="input" required minLength={3} maxLength={40} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} data-testid="deploy-name" /></Field>
        <Field label="Plan">
          <select className="input" value={f.planId} onChange={(e) => setF({ ...f, planId: e.target.value })} data-testid="deploy-plan">
            <option value="">Custom (RAM / vCPU / disk)</option>
            {packages.map((p) => <option key={p.id} value={p.id}>{p.name}: {p.ramGb} GB, {formatMoney(p.priceMinor, currency)}</option>)}
          </select>
        </Field>
        {!f.planId && (
          <>
            <Field label="RAM (GB)" hint={`${cfg.minRamGb} to ${adminRamMax(cfg)} GB`}><input className="input" type="number" inputMode="numeric" min={cfg.minRamGb} max={adminRamMax(cfg)} step={1} required value={f.ramGb} onChange={(e) => setF({ ...f, ramGb: e.target.value })} data-testid="deploy-ram" /></Field>
            <Field label="vCPU cores"><input className="input" type="number" inputMode="numeric" min={1} max={32} step={1} required value={f.vcpu} onChange={(e) => setF({ ...f, vcpu: e.target.value })} data-testid="deploy-vcpu" /></Field>
            <Field label="Disk (GB)"><input className="input" type="number" inputMode="numeric" min={1} max={4000} step={1} required value={f.diskGb} onChange={(e) => setF({ ...f, diskGb: e.target.value })} data-testid="deploy-disk" /></Field>
          </>
        )}
        <Field label="Software">
          <select className="input" value={f.software} onChange={(e) => setF({ ...f, software: e.target.value as SoftwareKey })} data-testid="deploy-software">
            {cfg.allowedSoftware.map((k) => <option key={k} value={k}>{label(k)}</option>)}
          </select>
        </Field>
        <Field label="Version">
          <select className="input" value={version} onChange={(e) => setF({ ...f, version: e.target.value })} data-testid="deploy-version">
            {versions.map((v) => <option key={v} value={v}>{v}</option>)}
          </select>
        </Field>
        <Field label="Subdomain (optional)"><input className="input" maxLength={40} value={f.subdomain} onChange={(e) => setF({ ...f, subdomain: e.target.value })} data-testid="deploy-subdomain" /></Field>
        <Field label="Internal note (audit log only)"><input className="input" maxLength={200} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} data-testid="deploy-note" /></Field>
      </div>
      {proxy && <p className="flex items-center gap-2 text-xs text-status-pending" role="note"><TriangleAlert className="h-3.5 w-3.5 flex-none" aria-hidden /> {PROXY_WARNING}</p>}

      <div>
        <span className="label" id="deploy-billing-label">Billing</span>
        <div role="radiogroup" aria-labelledby="deploy-billing-label" className="grid grid-cols-1 gap-1 rounded-xl border border-border-subtle p-1 sm:grid-cols-3">
          {BILLING_MODES.map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={f.billingMode === m}
              className={cn("min-h-11 rounded-lg px-3 text-sm font-semibold transition-colors motion-reduce:transition-none", f.billingMode === m ? "bg-brand/20 text-text-primary" : "text-text-secondary hover:bg-bg-elevated")}
              onClick={() => setF({ ...f, billingMode: m })}
              data-testid={`deploy-mode-${m}`}
            >
              {BILLING_MODE_LABEL[m]}
            </button>
          ))}
        </div>
        <p className="mt-1 text-xs text-text-secondary">{BILLING_MODE_HINT[f.billingMode]}</p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm" aria-live="polite">
          {quote.ok ? (
            <span className="text-text-secondary">
              {f.billingMode === "COMP" ? "Free" : <>Price <b className="tabular-nums text-text-primary">{formatMoney(quote.spec.monthlyMinor, currency)}</b> / 30 days</>}
              <span className="text-text-secondary"> · {quote.spec.ramGb} GB, {quote.spec.cpuCores} vCPU, {quote.spec.storageGb} GB</span>
            </span>
          ) : <span className="text-text-secondary">{quote.error}</span>}
          {short > 0 && <div className="mt-1 text-xs text-status-offline" role="alert">Insufficient funds: the wallet is short by <span className="tabular-nums">{formatMoney(short, currency)}</span>.</div>}
        </div>
        <button className="btn-primary min-h-11" disabled={pending || !customer || !quote.ok || short > 0} data-testid="deploy-submit">Deploy server</button>
      </div>
    </form>
  );
}
