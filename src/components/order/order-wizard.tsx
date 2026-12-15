"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Globe, Hash, Loader2, Rocket, Tag, Wallet, XCircle } from "lucide-react";
import type { StoreData } from "@/lib/store-types";
import { computeQuote, type PromoLike } from "@/lib/pricing";
import { formatMoney, toMajor } from "@/lib/money";
import { clampRam, monthlyPriceMinor, vcpuFor, nvmeFor, type SoftwareKey } from "@/lib/plan-config";
import { SOFTWARE_CARDS, softwareKeyFor, versionsForKey } from "@/lib/plan-software";
import { translate } from "@/lib/i18n-dict";
import { cn } from "@/lib/utils";
import { CapacityBadge } from "@/components/storefront/capacity-badge";
import { WaitlistForm } from "@/components/storefront/waitlist-form";
import { RamSlider, WorkloadChips, OrderSummaryCard, type SummaryLine } from "@/components/order/ram-picker";
import { TopUpModal } from "@/components/wallet/topup-modal";
import { useToast } from "@/components/ui/toast";
import { checkSubdomain, placeOrder, validatePromo } from "@/actions/order";

export type OrderInitial = { ramGb?: number; software?: string; version?: string; presetId?: string; name?: string };

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="card card-pad" data-testid={`order-step-${n}`}>
      <h2 className="mb-4 flex items-center gap-3 text-lg font-bold text-white">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand text-sm text-zinc-950">{n}</span>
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
  const lang = data.lang ?? "en";
  const tr = (k: string, v?: Record<string, string | number>) => translate(lang, k, v);
  const { settings, capacity, planConfig: cfg } = data;
  const currency = settings.currency;
  const available = capacity.remainingRamGb;

  const initialPreset = data.presets.find((p) => p.id === initial.presetId);
  const presetKey = initialPreset ? softwareKeyFor(initialPreset.software) : null;
  const allowed = cfg.allowedSoftware;
  const firstKey = (): SoftwareKey => {
    const wanted = (initial.software as SoftwareKey | undefined) ?? (presetKey && allowed.includes(presetKey) ? presetKey : undefined);
    return wanted && allowed.includes(wanted) ? wanted : allowed.includes("PAPER") ? "PAPER" : allowed[0];
  };

  const [ram, setRam] = useState(() => clampRam(initial.ramGb ?? initialPreset?.recommendedRamGb ?? 4, cfg, available));
  const [softwareKey, setSoftwareKey] = useState<SoftwareKey>(firstKey);
  const [version, setVersion] = useState(() => {
    const list = versionsForKey(firstKey());
    return initial.version && list.includes(initial.version) ? initial.version : list[0];
  });
  const [presetId, setPresetId] = useState<string | null>(initialPreset && presetKey === firstKey() ? initialPreset.id : null);
  const [name, setName] = useState(initial.name ?? "");
  const [addressMode, setAddressMode] = useState<"shared" | "subdomain">("shared");
  const [subdomain, setSubdomain] = useState("");
  const [subStatus, setSubStatus] = useState<{ state: "idle" | "checking" | "ok" | "bad"; reason?: string }>({ state: "idle" });
  const [addons, setAddons] = useState<string[]>([]);
  const [promoInput, setPromoInput] = useState("");
  const [promo, setPromo] = useState<PromoLike | null>(null);
  const [topUpOpen, setTopUpOpen] = useState(false);
  const [placing, setPlacing] = useState(false);

  const optionalAddons = data.addons.filter((a) => a.kind !== "CUSTOM_SUBDOMAIN");
  const subFee = cfg.customSubdomainPriceQar * 100;
  const versions = versionsForKey(softwareKey);
  const matchingPresets = data.presets.filter((p) => p.software === SOFTWARE_CARDS[softwareKey].software && !SOFTWARE_CARDS[softwareKey].bedrockEnabled);

  // keep RAM inside the live pool cap
  useEffect(() => {
    setRam((r) => clampRam(r, cfg, available));
  }, [available, cfg]);

  // live subdomain availability
  useEffect(() => {
    if (addressMode !== "subdomain" || !subdomain) {
      setSubStatus({ state: "idle" });
      return;
    }
    setSubStatus({ state: "checking" });
    const timer = setTimeout(async () => {
      const res = await checkSubdomain(subdomain);
      setSubStatus(res.available ? { state: "ok" } : { state: "bad", reason: res.reason });
    }, 400);
    return () => clearTimeout(timer);
  }, [subdomain, addressMode]);

  const quote = useMemo(() => {
    const base = { label: tr("cfg.line.ram", { gb: ram }), amount: monthlyPriceMinor(ram, cfg) };
    const lines = [
      ...(addressMode === "subdomain" && subFee > 0 ? [{ label: tr("cfg.line.sub"), amount: subFee }] : []),
      ...optionalAddons.filter((a) => addons.includes(a.slug)).map((a) => ({ label: a.name, amount: a.price })),
    ];
    return computeQuote(base, lines, promo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ram, cfg, addressMode, subFee, addons, promo, lang]);

  const extraLines: SummaryLine[] = [...quote.lines.slice(1), ...(quote.discount > 0 ? [{ label: `${tr("cfg.promo")} ${promo?.code ?? ""}`, amount: quote.discount, tone: "discount" as const }] : [])];
  const poolShort = available < cfg.minRamGb;
  const capacityProblem = capacity.outOfStock || poolShort ? tr("cfg.noCapacity") : null;
  const overCap = settings.maxOrderAmount !== null && quote.total > settings.maxOrderAmount;
  const missing = wallet !== null ? Math.max(0, quote.total - wallet) : 0;
  const insufficient = wallet !== null && missing > 0;
  const formError =
    capacityProblem ??
    (name.trim().length < 3 ? tr("cfg.fixName") : null) ??
    (addressMode === "subdomain" && subStatus.state !== "ok" ? tr("cfg.fixSub") : null);
  const topUpAmount = Math.max(Math.ceil(toMajor(missing) * 100) / 100, toMajor(settings.minTopUp));

  function pickSoftware(key: SoftwareKey) {
    setSoftwareKey(key);
    const list = versionsForKey(key);
    if (!list.includes(version)) setVersion(list[0]);
    setPresetId(null);
  }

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
      ramGb: ram,
      software: softwareKey,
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
      <div className="min-w-0 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CapacityBadge capacity={capacity} lang={lang} />
        </div>
        {capacity.outOfStock && <WaitlistForm capacity={capacity} lang={lang} />}

        <Step n={1} title={tr("cfg.step1")}>
          <RamSlider cfg={cfg} available={available} value={ram} onChange={setRam} lang={lang} disabled={!!capacityProblem} />
          <div className="mt-4">
            <WorkloadChips cfg={cfg} available={available} value={ram} onChange={setRam} lang={lang} />
          </div>
          {available < cfg.maxRamGb && !capacity.outOfStock && <p className="mt-3 text-xs text-zinc-500">{tr("cfg.poolLeft", { gb: available })}</p>}
        </Step>

        <Step n={2} title={tr("cfg.step2")}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {allowed.map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => pickSoftware(key)}
                data-testid={`software-${key}`}
                aria-pressed={softwareKey === key}
                className={cn("relative rounded-xl border p-3 text-start transition", softwareKey === key ? "border-brand bg-brand/10" : "border-white/10 hover:bg-white/5")}
              >
                {SOFTWARE_CARDS[key].recommended && <span className="badge absolute -top-2 end-3 bg-brand text-zinc-950">{tr("cfg.recommended")}</span>}
                <div className="font-semibold text-white">{tr(`sw.${key}`)}</div>
                <div className="mt-0.5 text-xs text-zinc-400">{tr(`sw.${key}.d`)}</div>
              </button>
            ))}
          </div>
          <label className="mt-4 block max-w-xs">
            <span className="label">{tr("cfg.version")}</span>
            <select className="input" value={version} onChange={(e) => setVersion(e.target.value)} data-testid="version-select" dir="ltr">
              {versions.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          {matchingPresets.length > 0 && (
            <>
              <span className="label mt-4">{tr("cfg.preset")}</span>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                <button type="button" onClick={() => setPresetId(null)} className={cn("rounded-xl border p-3 text-start text-sm", !presetId ? "border-brand bg-brand/10" : "border-white/10 hover:bg-white/5")}>
                  <div className="font-semibold text-white">⬜ {tr("cfg.presetBlank")}</div>
                </button>
                {matchingPresets.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setPresetId(p.id);
                      if (versions.includes(p.version)) setVersion(p.version);
                      if (p.recommendedRamGb > ram) setRam(clampRam(p.recommendedRamGb, cfg, available));
                    }}
                    className={cn("rounded-xl border p-3 text-start text-sm", presetId === p.id ? "border-brand bg-brand/10" : "border-white/10 hover:bg-white/5")}
                  >
                    <div className="font-semibold text-white">{p.icon} {p.name}</div>
                    <div className="text-xs text-zinc-400">{p.recommendedRamGb} GB+</div>
                  </button>
                ))}
              </div>
            </>
          )}
        </Step>

        <Step n={3} title={tr("cfg.step3")}>
          <label className="block">
            <span className="label">{tr("cfg.name")}</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={tr("cfg.namePh")} maxLength={40} data-testid="server-name" />
          </label>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <button type="button" onClick={() => setAddressMode("shared")} className={cn("rounded-xl border p-4 text-start", addressMode === "shared" ? "border-brand bg-brand/10" : "border-white/10 hover:bg-white/5")}>
              <div className="flex items-center gap-2 font-semibold text-white"><Hash className="h-4 w-4" /> {tr("cfg.addrShared")}</div>
              <div className="mt-1 font-mono text-sm text-zinc-400" dir="ltr">{sharedIp}:25xxx</div>
            </button>
            <button type="button" onClick={() => setAddressMode("subdomain")} data-testid="address-subdomain" className={cn("rounded-xl border p-4 text-start", addressMode === "subdomain" ? "border-brand bg-brand/10" : "border-white/10 hover:bg-white/5")}>
              <div className="flex flex-wrap items-center gap-2 font-semibold text-white">
                <Globe className="h-4 w-4" /> {tr("cfg.addrSub")} —{" "}
                <span className="tabular-nums">{subFee > 0 ? tr("cfg.subFee", { price: formatMoney(subFee, currency) }) : tr("cfg.subFree")}</span>
              </div>
              <div className="mt-1 font-mono text-sm text-zinc-400" dir="ltr">yourname.{settings.domainSuffix}</div>
            </button>
          </div>
          <p className="mt-2 text-xs text-zinc-500">{tr("cfg.numericNote")}</p>
          {addressMode === "subdomain" && (
            <div className="mt-3">
              <div className="flex items-center overflow-hidden rounded-xl border border-white/10 bg-zinc-950/70 focus-within:border-brand" dir="ltr">
                <input
                  className="min-w-0 flex-1 bg-transparent px-3 py-2 font-mono text-sm outline-none"
                  value={subdomain}
                  onChange={(e) => setSubdomain(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
                  placeholder="myserver"
                  maxLength={32}
                  aria-label="Subdomain"
                  data-testid="subdomain-input"
                />
                <span className="border-l border-white/10 px-3 py-2 font-mono text-sm text-zinc-400">.{settings.domainSuffix}</span>
              </div>
              <div className="mt-1.5 min-h-5 text-xs" data-testid="subdomain-status" data-state={subStatus.state}>
                {subStatus.state === "checking" && <span className="inline-flex items-center gap-1 text-zinc-400"><Loader2 className="h-3 w-3 animate-spin" /> {tr("cfg.checking")}</span>}
                {subStatus.state === "ok" && <span className="inline-flex items-center gap-1 font-semibold text-emerald-400"><CheckCircle2 className="h-3.5 w-3.5" /> {tr("cfg.available")}</span>}
                {subStatus.state === "bad" && <span className="inline-flex items-center gap-1 font-semibold text-red-400"><XCircle className="h-3.5 w-3.5" /> {tr("cfg.taken")}{subStatus.reason ? ` — ${subStatus.reason}` : ""}</span>}
              </div>
            </div>
          )}
          {optionalAddons.length > 0 && (
            <>
              <span className="label mt-4">{tr("cfg.addons")}</span>
              <div className="grid gap-2 md:grid-cols-2">
                {optionalAddons.map((a) => (
                  <label key={a.id} className={cn("flex cursor-pointer items-start gap-3 rounded-xl border p-3", addons.includes(a.slug) ? "border-brand bg-brand/10" : "border-white/10")}>
                    <input type="checkbox" className="mt-1 accent-[var(--brand)]" checked={addons.includes(a.slug)} onChange={(e) => setAddons((x) => (e.target.checked ? [...x, a.slug] : x.filter((y) => y !== a.slug)))} />
                    <span>
                      <span className="block text-sm font-semibold text-white">{a.name} · <span className="tabular-nums">{formatMoney(a.price, currency)}</span>{tr("cfg.perMonth")}</span>
                      {a.description && <span className="text-xs text-zinc-400">{a.description}</span>}
                    </span>
                  </label>
                ))}
              </div>
            </>
          )}
        </Step>

        <Step n={4} title={tr("cfg.step4")}>
          <div className="space-y-4">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Tag className="absolute start-3 top-2.5 h-4 w-4 text-zinc-500" />
                <input className="input ps-9 uppercase" value={promoInput} onChange={(e) => setPromoInput(e.target.value)} placeholder={tr("cfg.promo")} aria-label={tr("cfg.promo")} />
              </div>
              <button className="btn-ghost" onClick={applyPromo} type="button">{tr("cfg.apply")}</button>
            </div>
            <p className="text-xs text-zinc-500">{tr("cfg.renews", { price: formatMoney(quote.subtotal, currency) })}</p>
            {wallet === null ? (
              <Link href={loginHref} className="btn-primary w-full py-3" data-testid="deploy-button">{tr("cfg.signIn")}</Link>
            ) : (
              <>
                <div className="flex items-center justify-between rounded-xl bg-white/5 px-3 py-2 text-sm" data-testid="wallet-balance">
                  <span className="inline-flex items-center gap-2 text-zinc-300"><Wallet className="h-4 w-4" /> {tr("cfg.wallet")}</span>
                  <span className={cn("font-mono font-semibold tabular-nums", insufficient ? "text-red-400" : "text-brand")} dir="ltr">{formatMoney(wallet, currency)}</span>
                </div>
                {insufficient ? (
                  <button type="button" className="btn-danger w-full py-3" onClick={() => setTopUpOpen(true)} data-testid="deploy-button" data-state="add-funds">
                    <Wallet className="h-4 w-4" /> {tr("cfg.addFunds", { price: formatMoney(missing, currency) })}
                  </button>
                ) : (
                  <button type="button" className="btn-primary w-full py-3" disabled={placing || !!formError || overCap} onClick={checkout} data-testid="deploy-button" data-state="deploy">
                    {placing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Rocket className="h-4 w-4" />}
                    {tr("cfg.deploy", { price: formatMoney(quote.total, currency) })}
                  </button>
                )}
                {formError && <p className="text-center text-xs text-amber-400">{formError}</p>}
                {overCap && settings.maxOrderAmount !== null && <p className="text-center text-xs text-amber-400">Orders are limited to {formatMoney(settings.maxOrderAmount, currency)} — pick less RAM or contact support.</p>}
              </>
            )}
            <p className="text-center text-[11px] text-zinc-500">{tr("cfg.walletOnly")}</p>
          </div>
        </Step>
      </div>

      <aside className="lg:sticky lg:top-20 lg:self-start">
        <OrderSummaryCard cfg={cfg} ram={ram} currency={currency} lang={lang} lines={extraLines} total={quote.total}>
          <span className="sr-only" data-testid="summary-spec" data-vcpu={vcpuFor(ram, cfg.vcpuTiers)} data-nvme={nvmeFor(ram, cfg)} />
        </OrderSummaryCard>
      </aside>
      <TopUpModal
        open={topUpOpen}
        onClose={() => setTopUpOpen(false)}
        initialAmount={topUpAmount}
        stayOnPage
        config={{
          instructions: settings.topUpInstructions,
          currency,
          minTopUp: settings.minTopUp,
          stripeEnabled: settings.stripeEnabled,
          maxWalletCap: settings.maxWalletCap,
          maxOrderAmount: settings.maxOrderAmount,
          balance: wallet ?? undefined,
        }}
      />
    </div>
  );
}
