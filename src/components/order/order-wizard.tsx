"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Globe, Hash, Loader2, Tag, Wallet, XCircle, Rocket } from "lucide-react";
import type { StoreData } from "@/lib/store-types";
import { computeQuote, customPrice, type PromoLike } from "@/lib/pricing";
import { formatMoney } from "@/lib/money";
import { BEDROCK_SOFTWARE, JAVA_SOFTWARE, SOFTWARE_INFO, versionsFor } from "@/lib/minecraft";
import { cn } from "@/lib/utils";
import { PlanCard, ResourceSliders, type CustomSpec } from "@/components/storefront/sections";
import { CapacityBadge, capacityHeadline } from "@/components/storefront/capacity-badge";
import { WaitlistForm } from "@/components/storefront/waitlist-form";
import { TopUpModal } from "@/components/wallet/topup-modal";
import { useToast } from "@/components/ui/toast";
import { checkSubdomain, placeOrder, validatePromo } from "@/actions/order";
import type { Software } from "@prisma/client";

export type OrderInitial = { planSlug?: string; custom?: Partial<CustomSpec>; presetId?: string };

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="card card-pad">
      <h2 className="mb-4 flex items-center gap-3 text-lg font-bold text-white">
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand text-sm text-zinc-950">{n}</span>
        {title}
      </h2>
      {children}
    </section>
  );
}

export function OrderWizard({
  data,
  wallet,
  sharedIp,
  initial,
  loginHref,
}: {
  data: StoreData;
  wallet: number | null;
  sharedIp: string;
  initial: OrderInitial;
  loginHref: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const { settings, capacity } = data;
  const initialPreset = data.presets.find((p) => p.id === initial.presetId);
  const fitsPlan = data.plans.find((p) => p.slug === initial.planSlug && p.ramGb <= capacity.remainingRamGb);

  const [mode, setMode] = useState<"plan" | "custom">(initial.custom || !data.plans.length ? "custom" : "plan");
  const [planSlug, setPlanSlug] = useState<string | undefined>(fitsPlan?.slug ?? data.plans.find((p) => p.ramGb <= capacity.remainingRamGb && (!initialPreset || p.ramGb >= initialPreset.recommendedRamGb))?.slug);
  const [spec, setSpec] = useState<CustomSpec>({
    ramGb: Math.max(1, Math.min(initial.custom?.ramGb ?? initialPreset?.recommendedRamGb ?? 4, capacity.remainingRamGb || 1)),
    cpuCores: Math.min(initial.custom?.cpuCores ?? 2, settings.maxCpuCores),
    storageGb: Math.min(initial.custom?.storageGb ?? 30, settings.maxStorageGb),
    databases: Math.min(initial.custom?.databases ?? 1, settings.maxDatabases),
    backupSlots: Math.min(initial.custom?.backupSlots ?? 2, settings.maxBackupSlots),
  });
  const [edition, setEdition] = useState<"JAVA" | "BEDROCK">(initialPreset?.edition ?? "JAVA");
  const [software, setSoftware] = useState<Software>((initialPreset?.software as Software) ?? "PAPER");
  const [version, setVersion] = useState(initialPreset?.version ?? versionsFor("PAPER")[0]);
  const [presetId, setPresetId] = useState<string | null>(initialPreset?.id ?? null);
  const [name, setName] = useState("");
  const [addressMode, setAddressMode] = useState<"shared" | "subdomain">("shared");
  const [subdomain, setSubdomain] = useState("");
  const [subStatus, setSubStatus] = useState<{ state: "idle" | "checking" | "ok" | "bad"; reason?: string }>({ state: "idle" });
  const [addons, setAddons] = useState<string[]>([]);
  const [promoInput, setPromoInput] = useState("");
  const [promo, setPromo] = useState<PromoLike | null>(null);
  const [topUpOpen, setTopUpOpen] = useState(false);
  const [placing, setPlacing] = useState(false);

  const subdomainAddon = data.addons.find((a) => a.kind === "CUSTOM_SUBDOMAIN");
  const optionalAddons = data.addons.filter((a) => a.kind !== "CUSTOM_SUBDOMAIN");
  const plan = data.plans.find((p) => p.slug === planSlug);

  // keep custom RAM within the live cap
  useEffect(() => {
    if (spec.ramGb > capacity.remainingRamGb && capacity.remainingRamGb >= 1) setSpec((s) => ({ ...s, ramGb: capacity.remainingRamGb }));
  }, [capacity.remainingRamGb, spec.ramGb]);

  // live subdomain availability
  useEffect(() => {
    if (addressMode !== "subdomain" || !subdomain) {
      setSubStatus({ state: "idle" });
      return;
    }
    setSubStatus({ state: "checking" });
    const t = setTimeout(async () => {
      const res = await checkSubdomain(subdomain);
      setSubStatus(res.available ? { state: "ok" } : { state: "bad", reason: res.reason });
    }, 400);
    return () => clearTimeout(t);
  }, [subdomain, addressMode]);

  const quote = useMemo(() => {
    const base =
      mode === "plan" && plan
        ? { label: `${plan.name} plan`, amount: plan.price }
        : { label: `Custom: ${spec.ramGb} GB · ${spec.cpuCores} vCPU · ${spec.storageGb} GB`, amount: customPrice(spec, settings) };
    const lines = [
      ...(addressMode === "subdomain" && subdomainAddon ? [{ label: subdomainAddon.name, amount: subdomainAddon.price }] : []),
      ...optionalAddons.filter((a) => addons.includes(a.slug)).map((a) => ({ label: a.name, amount: a.price })),
    ];
    return computeQuote(base, lines, promo);
  }, [mode, plan, spec, settings, addressMode, subdomainAddon, optionalAddons, addons, promo]);

  const ram = mode === "plan" ? plan?.ramGb ?? 0 : spec.ramGb;
  const capacityProblem = capacity.outOfStock ? `${capacityHeadline(capacity)}.` : ram > capacity.remainingRamGb ? `Only ${capacity.remainingRamGb} GB RAM available.` : null;
  const overCap = settings.maxOrderAmount !== null && quote.total > settings.maxOrderAmount;
  const insufficient = wallet !== null && wallet < quote.total;
  const formError =
    capacityProblem ??
    (mode === "plan" && !plan ? "Choose a plan." : null) ??
    (name.trim().length < 3 ? "Give your server a name (3+ characters)." : null) ??
    (addressMode === "subdomain" && subStatus.state !== "ok" ? "Choose an available subdomain." : null);

  const softwareList = edition === "JAVA" ? JAVA_SOFTWARE : BEDROCK_SOFTWARE;
  const presets = data.presets.filter((p) => p.edition === edition);

  async function applyPromo() {
    if (!promoInput.trim()) return;
    const res = await validatePromo(promoInput);
    if (res.ok && res.data) {
      setPromo(res.data);
      toast("success", `Promo ${res.data.code} applied`);
    } else if (!res.ok) {
      setPromo(null);
      toast("error", res.error);
    }
  }

  async function checkout() {
    if (formError) return toast("error", formError);
    setPlacing(true);
    const res = await placeOrder({
      name,
      planSlug: mode === "plan" ? planSlug : undefined,
      custom: mode === "custom" ? spec : undefined,
      edition,
      software,
      version,
      presetId,
      addressMode,
      subdomain: addressMode === "subdomain" ? subdomain : undefined,
      addons,
      promoCode: promo?.code,
    });
    setPlacing(false);
    if (res.ok && res.data) {
      toast("success", res.message ?? "Server ordered");
      router.push(`/dashboard/servers/${res.data.serverId}?welcome=1`);
      router.refresh();
    } else if (!res.ok) toast("error", res.error);
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CapacityBadge capacity={capacity} />
        </div>
        {capacity.outOfStock && <WaitlistForm capacity={capacity} />}

        <Step n={1} title="Resources">
          <div className="mb-4 inline-flex rounded-xl border border-white/10 p-1">
            {(["plan", "custom"] as const).map((m) => (
              <button key={m} onClick={() => setMode(m)} className={cn("rounded-lg px-4 py-1.5 text-sm font-semibold", mode === m ? "bg-brand text-zinc-950" : "text-zinc-300")}>
                {m === "plan" ? "Pre-built plans" : "Custom sliders"}
              </button>
            ))}
          </div>
          {mode === "plan" ? (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              {data.plans.map((p) => (
                <PlanCard key={p.id} plan={p} ctx={data} selected={planSlug === p.slug} onSelect={() => setPlanSlug(p.slug)} />
              ))}
            </div>
          ) : (
            <ResourceSliders spec={spec} onChange={setSpec} ctx={data} />
          )}
        </Step>

        <Step n={2} title="Software, version & preset">
          <div className="grid gap-4 md:grid-cols-[auto_1fr]">
            <div>
              <span className="label">Edition</span>
              <div className="inline-flex rounded-xl border border-white/10 p-1">
                {(["JAVA", "BEDROCK"] as const).map((e) => (
                  <button
                    key={e}
                    onClick={() => {
                      setEdition(e);
                      const sw = e === "JAVA" ? "PAPER" : "BEDROCK";
                      setSoftware(sw);
                      setVersion(versionsFor(sw)[0]);
                      setPresetId(null);
                    }}
                    className={cn("rounded-lg px-4 py-1.5 text-sm font-semibold", edition === e ? "bg-accent text-white" : "text-zinc-300")}
                  >
                    {e === "JAVA" ? "Java" : "Bedrock"}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <span className="label">Version</span>
              <select className="input" value={version} onChange={(e) => setVersion(e.target.value)}>
                {versionsFor(software).map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </div>
          </div>
          <span className="label mt-4">Software</span>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {softwareList.map((sw) => (
              <button
                key={sw}
                onClick={() => {
                  setSoftware(sw);
                  if (!versionsFor(sw).includes(version)) setVersion(versionsFor(sw)[0]);
                  setPresetId(null);
                }}
                className={cn("rounded-xl border p-3 text-left transition", software === sw ? "border-brand bg-brand/10" : "border-white/10 hover:bg-white/5")}
              >
                <div className="font-semibold text-white">{SOFTWARE_INFO[sw].label}</div>
                <div className="text-xs text-zinc-400">{SOFTWARE_INFO[sw].description}</div>
              </button>
            ))}
          </div>
          {presets.length > 0 && (
            <>
              <span className="label mt-4">1-click preset (optional)</span>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                <button onClick={() => setPresetId(null)} className={cn("rounded-xl border p-3 text-left text-sm", !presetId ? "border-brand bg-brand/10" : "border-white/10 hover:bg-white/5")}>
                  <div className="font-semibold text-white">⬜ Blank server</div>
                  <div className="text-xs text-zinc-400">Start from scratch</div>
                </button>
                {presets.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => {
                      setPresetId(p.id);
                      setSoftware(p.software as Software);
                      setVersion(p.version);
                    }}
                    className={cn("rounded-xl border p-3 text-left text-sm", presetId === p.id ? "border-brand bg-brand/10" : "border-white/10 hover:bg-white/5")}
                  >
                    <div className="font-semibold text-white">
                      {p.icon} {p.name}
                    </div>
                    <div className="text-xs text-zinc-400">
                      {SOFTWARE_INFO[p.software as Software]?.label} {p.version} · {p.recommendedRamGb} GB+ recommended
                    </div>
                  </button>
                ))}
              </div>
            </>
          )}
        </Step>

        <Step n={3} title="Name & address">
          <label className="block">
            <span className="label">Server name</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="My PvP Server" maxLength={40} />
          </label>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <button onClick={() => setAddressMode("shared")} className={cn("rounded-xl border p-4 text-left", addressMode === "shared" ? "border-brand bg-brand/10" : "border-white/10 hover:bg-white/5")}>
              <div className="flex items-center gap-2 font-semibold text-white">
                <Hash className="h-4 w-4" /> Shared numeric IP — Free
              </div>
              <div className="mt-1 font-mono text-sm text-zinc-400">{sharedIp}:auto-assigned port</div>
            </button>
            {subdomainAddon && (
              <button onClick={() => setAddressMode("subdomain")} className={cn("rounded-xl border p-4 text-left", addressMode === "subdomain" ? "border-brand bg-brand/10" : "border-white/10 hover:bg-white/5")}>
                <div className="flex items-center gap-2 font-semibold text-white">
                  <Globe className="h-4 w-4" /> Custom subdomain — {formatMoney(subdomainAddon.price, settings.currency)}/mo
                </div>
                <div className="mt-1 font-mono text-sm text-zinc-400">yourname.{settings.domainSuffix}</div>
              </button>
            )}
          </div>
          {addressMode === "subdomain" && (
            <div className="mt-3">
              <div className="flex items-center overflow-hidden rounded-xl border border-white/10 bg-zinc-950/70 focus-within:border-brand">
                <input
                  className="flex-1 bg-transparent px-3 py-2 font-mono text-sm outline-none"
                  value={subdomain}
                  onChange={(e) => setSubdomain(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
                  placeholder="myserver"
                  maxLength={32}
                  aria-label="Subdomain"
                />
                <span className="border-l border-white/10 px-3 py-2 font-mono text-sm text-zinc-400">.{settings.domainSuffix}</span>
              </div>
              <div className="mt-1.5 h-5 text-xs">
                {subStatus.state === "checking" && <span className="inline-flex items-center gap-1 text-zinc-400"><Loader2 className="h-3 w-3 animate-spin" /> Checking…</span>}
                {subStatus.state === "ok" && <span className="inline-flex items-center gap-1 text-emerald-400"><CheckCircle2 className="h-3.5 w-3.5" /> {subdomain}.{settings.domainSuffix} is available</span>}
                {subStatus.state === "bad" && <span className="inline-flex items-center gap-1 text-red-400"><XCircle className="h-3.5 w-3.5" /> {subStatus.reason}</span>}
              </div>
            </div>
          )}
          {optionalAddons.length > 0 && (
            <>
              <span className="label mt-4">Add-ons</span>
              <div className="grid gap-2 md:grid-cols-2">
                {optionalAddons.map((a) => (
                  <label key={a.id} className={cn("flex cursor-pointer items-start gap-3 rounded-xl border p-3", addons.includes(a.slug) ? "border-brand bg-brand/10" : "border-white/10")}>
                    <input
                      type="checkbox"
                      className="mt-1 accent-[var(--brand)]"
                      checked={addons.includes(a.slug)}
                      onChange={(e) => setAddons((x) => (e.target.checked ? [...x, a.slug] : x.filter((y) => y !== a.slug)))}
                    />
                    <span>
                      <span className="block text-sm font-semibold text-white">
                        {a.name} · {formatMoney(a.price, settings.currency)}/mo
                      </span>
                      {a.description && <span className="text-xs text-zinc-400">{a.description}</span>}
                    </span>
                  </label>
                ))}
              </div>
            </>
          )}
        </Step>
      </div>

      <aside className="lg:sticky lg:top-20 lg:self-start">
        <div className="card card-pad space-y-4">
          <h2 className="text-lg font-bold text-white">Order summary</h2>
          <ul className="space-y-2 text-sm">
            {quote.lines.map((l, i) => (
              <li key={i} className="flex justify-between gap-3">
                <span className="text-zinc-300">{l.label}</span>
                <span className="font-mono text-white">{formatMoney(l.amount, settings.currency)}</span>
              </li>
            ))}
            {quote.discount > 0 && (
              <li className="flex justify-between text-emerald-400">
                <span>Promo {promo?.code}</span>
                <span className="font-mono">−{formatMoney(quote.discount, settings.currency)}</span>
              </li>
            )}
          </ul>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Tag className="absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
              <input className="input pl-9 uppercase" value={promoInput} onChange={(e) => setPromoInput(e.target.value)} placeholder="Promo code" aria-label="Promo code" />
            </div>
            <button className="btn-ghost" onClick={applyPromo} type="button">
              Apply
            </button>
          </div>
          <div className="flex items-end justify-between border-t border-white/10 pt-4">
            <span className="text-zinc-300">Due today</span>
            <span className="text-3xl font-black text-white">{formatMoney(quote.total, settings.currency)}</span>
          </div>
          <p className="text-xs text-zinc-500">Renews monthly at {formatMoney(quote.subtotal, settings.currency)} from your wallet (auto-renew can be turned off).</p>

          {wallet === null ? (
            <Link href={loginHref} className="btn-primary w-full">
              Sign in to checkout
            </Link>
          ) : (
            <>
              <div className="flex items-center justify-between rounded-xl bg-white/5 px-3 py-2 text-sm">
                <span className="inline-flex items-center gap-2 text-zinc-300">
                  <Wallet className="h-4 w-4" /> Wallet balance
                </span>
                <span className={cn("font-mono font-semibold", insufficient ? "text-red-400" : "text-brand")}>{formatMoney(wallet, settings.currency)}</span>
              </div>
              {insufficient ? (
                <button className="btn-danger w-full" onClick={() => setTopUpOpen(true)}>
                  Insufficient Balance — Open Top-Up Ticket
                </button>
              ) : (
                <button className="btn-primary w-full py-3" disabled={placing || !!capacityProblem || overCap} onClick={checkout}>
                  {placing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Rocket className="h-4 w-4" />}
                  {capacity.spotsRemaining === 0 ? "Currently full — join the waitlist" : capacityProblem ? "Out of Stock / Waitlist" : `Pay ${formatMoney(quote.total, settings.currency)} & deploy`}
                </button>
              )}
              {formError && !capacityProblem && <p className="text-center text-xs text-amber-400">{formError}</p>}
              {overCap && settings.maxOrderAmount !== null && (
                <p className="text-center text-xs text-amber-400">Orders are limited to {formatMoney(settings.maxOrderAmount, settings.currency)} — pick a smaller plan or contact support.</p>
              )}
            </>
          )}
          <p className="text-center text-[11px] text-zinc-500">Payment is taken from your account wallet only. No cards are accepted.</p>
        </div>
      </aside>
      <TopUpModal
        open={topUpOpen}
        onClose={() => setTopUpOpen(false)}
        config={{
          instructions: settings.topUpInstructions,
          currency: settings.currency,
          minTopUp: settings.minTopUp,
          stripeEnabled: settings.stripeEnabled,
          maxWalletCap: settings.maxWalletCap,
          maxOrderAmount: settings.maxOrderAmount,
          balance: wallet ?? undefined,
        }}
        suggested={wallet !== null ? quote.total - wallet : undefined}
      />
    </div>
  );
}
