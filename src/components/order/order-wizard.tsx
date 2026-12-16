"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Cpu, Globe, Hash, HardDrive, Loader2, MemoryStick, Rocket, Tag, Users, Wallet, XCircle } from "lucide-react";
import type { StoreData } from "@/lib/store-types";
import { computeQuote, type PromoLike } from "@/lib/pricing";
import { formatMoney, toMajor } from "@/lib/money";
import { clampRam, monthlyPriceMinor, vcpuFor, nvmeFor, type SoftwareKey } from "@/lib/plan-config";
import { NO_EXTRAS, builderBreakdown, type BuilderExtras } from "@/lib/builder-limits";
import { packageSoldOut, packagesEnabled, sliderEnabled, type StorePackage } from "@/lib/packages";
import { orderAvailability } from "@/lib/order-availability";
import { SOFTWARE_CARDS, softwareKeyFor, versionsForKey } from "@/lib/plan-software";
import { translate } from "@/lib/i18n-dict";
import { cn } from "@/lib/utils";
import { CapacityBadge } from "@/components/storefront/capacity-badge";
import { WaitlistForm } from "@/components/storefront/waitlist-form";
import { RamSlider, visibleWorkloadChips, OrderSummaryCard, CapacityGuidanceLine, type SummaryLine } from "@/components/order/ram-picker";
import { tierShortcutsExcluding } from "@/lib/tier-shortcuts";
import { recommendedJava } from "@/lib/java";
import { TopUpModal } from "@/components/wallet/topup-modal";
import { useToast } from "@/components/ui/toast";
import { validateSubdomain } from "@/lib/subdomain-rules";
import { slugFromName } from "@/lib/server-slug";
import { PolicyNotice } from "@/components/policy-page";
import { checkPort, checkServerName, checkSubdomain, placeOrder, validatePromo } from "@/actions/order";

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
  view = "all",
  isAdmin = false,
}: {
  data: StoreData;
  wallet: number | null;
  sharedIp: string;
  initial: OrderInitial;
  loginHref: string;
  /** "plans" shows preset packages only, "custom" the RAM slider only, "all" both (the /order page) */
  view?: "all" | "plans" | "custom";
  /** ADMIN viewers get the admin caps in the builder (server re-checks the role on every order) */
  isAdmin?: boolean;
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

  const showPackages = view !== "custom" && packagesEnabled(cfg.packageMode) && data.packages.length > 0;
  const showSlider = view !== "plans" && sliderEnabled(cfg.packageMode) && available >= cfg.minRamGb;
  const orderablePackages = showPackages ? data.packages.filter((p) => !packageSoldOut(p, available)) : [];
  const [pkgId, setPkgId] = useState<string | null>(() => (showPackages && !(showSlider && initial.ramGb) && orderablePackages[0] ? orderablePackages[0].id : null));
  const pkg: StorePackage | null = showPackages ? data.packages.find((p) => p.id === pkgId) ?? null : null;
  const [extras, setExtras] = useState<BuilderExtras>(NO_EXTRAS);
  const [ram, setRam] = useState(() => clampRam(initial.ramGb ?? initialPreset?.recommendedRamGb ?? 4, cfg, available));
  const [softwareKey, setSoftwareKey] = useState<SoftwareKey>(firstKey);
  const [version, setVersion] = useState(() => {
    const list = versionsForKey(firstKey());
    return initial.version && list.includes(initial.version) ? initial.version : list[0];
  });
  const [presetId, setPresetId] = useState<string | null>(initialPreset && presetKey === firstKey() ? initialPreset.id : null);
  const [name, setName] = useState(initial.name ?? "");
  const [addressMode, setAddressMode] = useState<"shared" | "subdomain">("shared");
  const [portInput, setPortInput] = useState("");
  const [portStatus, setPortStatus] = useState<{ state: "idle" | "checking" | "available" | "in_use" | "out_of_range"; message?: string }>({ state: "idle" });
  const [subdomain, setSubdomain] = useState("");
  const [nameStatus, setNameStatus] = useState<{ state: "idle" | "checking" | "ok" | "bad"; slug?: string; reason?: string }>({ state: "idle" });
  const [subStatus, setSubStatus] = useState<{ state: "idle" | "checking" | "ok" | "bad"; reason?: string }>({ state: "idle" });
  const [promoInput, setPromoInput] = useState("");
  const [promo, setPromo] = useState<PromoLike | null>(null);
  const [topUpOpen, setTopUpOpen] = useState(false);
  const [placing, setPlacing] = useState(false);

  const subFee = cfg.customSubdomainPriceQar * 100;
  const versions = versionsForKey(softwareKey);
  const sizeChips = showSlider ? visibleWorkloadChips(cfg, available) : [];
  // tier shortcuts fill the same "Start from" picker; sizes an admin chip already offers are skipped so no size shows twice
  const tierCards = showSlider ? tierShortcutsExcluding(cfg, available, sizeChips) : [];
  // exactly one tile looks selected: a size shortcut when the RAM matches one, otherwise "Blank server" (when no game preset is chosen)
  const shortcutActive = !pkg && (tierCards.some((t) => t.ramGb === ram) || sizeChips.some((c) => c.ramGb === ram));
  const matchingPresets = data.presets.filter((p) => p.software === SOFTWARE_CARDS[softwareKey].software && !SOFTWARE_CARDS[softwareKey].bedrockEnabled);

  // keep RAM inside the live pool cap
  useEffect(() => {
    setRam((r) => clampRam(r, cfg, available));
  }, [available, cfg]);

  // live server-name availability (the name becomes the permanent folder key)
  useEffect(() => {
    if (!name.trim()) {
      setNameStatus({ state: "idle" });
      return;
    }
    const local = slugFromName(name);
    if (local.error) {
      setNameStatus({ state: "bad", slug: local.slug, reason: local.error });
      return;
    }
    setNameStatus({ state: "checking", slug: local.slug });
    let stale = false;
    const timer = setTimeout(async () => {
      const res = await checkServerName(name);
      if (!stale) setNameStatus(res.available ? { state: "ok", slug: res.slug } : { state: "bad", slug: res.slug, reason: res.reason });
    }, 400);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [name]);

  // native Bedrock software publishes a UDP port; everything else a Java TCP port
  const nativeBedrock = !SOFTWARE_CARDS[softwareKey].bedrockEnabled && SOFTWARE_CARDS[softwareKey].software === "BEDROCK";
  // live port availability
  useEffect(() => {
    if (!portInput) {
      setPortStatus({ state: "idle" });
      return;
    }
    setPortStatus({ state: "checking" });
    let stale = false;
    const timer = setTimeout(async () => {
      const res = await checkPort(nativeBedrock ? "BEDROCK" : "JAVA", Number(portInput)).catch(() => null);
      if (!stale) setPortStatus(res ? { state: res.state, message: res.message } : { state: "out_of_range", message: "Could not check the port, try again" });
    }, 350);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [portInput, nativeBedrock]);

  // live subdomain availability
  useEffect(() => {
    if (addressMode !== "subdomain" || !subdomain) {
      setSubStatus({ state: "idle" });
      return;
    }
    const local = validateSubdomain(subdomain);
    if (local) {
      setSubStatus({ state: "bad", reason: local });
      return;
    }
    setSubStatus({ state: "checking" });
    let stale = false;
    const timer = setTimeout(async () => {
      const res = await checkSubdomain(subdomain);
      if (!stale) setSubStatus(res.available ? { state: "ok" } : { state: "bad", reason: res.reason });
    }, 400);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [subdomain, addressMode]);

  const specRam = pkg ? pkg.ramGb : ram;
  const quote = useMemo(() => {
    const base = pkg ? { label: tr("cfg.pkgPackage", { name: lang === "ar" && pkg.nameAr ? pkg.nameAr : pkg.name }), amount: pkg.priceMinor } : { label: tr("cfg.line.ram", { gb: ram }), amount: monthlyPriceMinor(ram, cfg) };
    // Custom builds: priced extras (vCPU, disk, backups, databases, player slots) from the same formula the server uses
    const builderExtra = pkg ? [] : builderBreakdown(cfg, ram, available, { isAdmin, extras }).rows.filter((r) => r.id !== "ram" && r.subtotal > 0).map((r) => ({ label: `${r.label} × ${r.extraQty}`, amount: r.subtotal }));
    const lines = [
      ...builderExtra,
      ...(addressMode === "subdomain" && subFee > 0 ? [{ label: tr("cfg.line.sub"), amount: subFee }] : []),
    ];
    return computeQuote(base, lines, promo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ram, pkg, cfg, addressMode, subFee, promo, lang, extras, isAdmin, available]);

  const extraLines: SummaryLine[] = [...quote.lines.slice(1), ...(quote.discount > 0 ? [{ label: `${tr("cfg.promo")} ${promo?.code ?? ""}`, amount: quote.discount, tone: "discount" as const }] : [])];
  const minOrderRamGb = Math.min(showSlider || !showPackages ? cfg.minRamGb : Infinity, ...(showPackages ? data.packages : []).map((p) => p.ramGb));
  const availability = orderAvailability({
    remainingSlots: capacity.remainingSlots,
    remainingRamGb: capacity.remainingRamGb,
    spotsRemaining: capacity.spotsRemaining,
    minOrderRamGb: Number.isFinite(minOrderRamGb) ? minOrderRamGb : cfg.minRamGb,
  });
  const nothingToOrder = !showSlider && orderablePackages.length === 0;
  const waitlisted = capacity.outOfStock || availability.state === "waitlist" || nothingToOrder;
  const capacityProblem = waitlisted ? tr("cfg.noCapacity") : null;
  const overCap = settings.maxOrderAmount !== null && quote.total > settings.maxOrderAmount;
  const missing = wallet !== null ? Math.max(0, quote.total - wallet) : 0;
  const insufficient = wallet !== null && missing > 0;
  const formError =
    capacityProblem ??
    (name.trim().length < 3 ? tr("cfg.fixName") : null) ??
    (nameStatus.state !== "ok" ? (nameStatus.state === "bad" && nameStatus.reason ? nameStatus.reason : tr("cfg.fixName")) : null) ??
    (addressMode === "subdomain" && subStatus.state !== "ok" ? tr("cfg.fixSub") : null) ??
    (portInput && portStatus.state !== "available" ? (portStatus.state === "checking" ? "Checking the port…" : portStatus.message ?? "Choose an available port or leave the port empty") : null);
  const topUpAmount = Math.max(Math.ceil(toMajor(missing) * 100) / 100, toMajor(settings.minTopUp));

  // The sticky mobile bar steps aside while the in-page checkout (or the site footer) is on screen, so two deploy buttons never sit side by side.
  const [barHidden, setBarHidden] = useState(false);
  useEffect(() => {
    const targets = [document.querySelector('[data-testid="order-step-4"]'), document.querySelector("footer")].filter((el): el is Element => !!el);
    if (!targets.length || typeof IntersectionObserver === "undefined") return;
    const inView = new Set<Element>();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) (e.isIntersecting ? inView.add(e.target) : inView.delete(e.target));
      setBarHidden(inView.size > 0);
    });
    targets.forEach((t) => io.observe(t));
    return () => io.disconnect();
  }, [waitlisted]);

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
      extras: pkg ? undefined : extras,
      packageId: pkg?.id ?? null,
      software: softwareKey,
      version,
      presetId,
      addressMode,
      subdomain: addressMode === "subdomain" ? subdomain : undefined,
      port: portInput ? Number(portInput) : null,
      promoCode: promo?.code,
    });
    setPlacing(false);
    if (res.ok && res.data) {
      toast("success", res.message ?? "Server ordered");
      router.push(`/dashboard/servers/${res.data.serverId}?welcome=1`);
      router.refresh();
    } else if (!res.ok) toast("error", res.error);
  }

  /** The primary action for the current state; the in-page button and the sticky mobile bar share it so they never drift apart. */
  function deployAction(testId: string, compact: boolean) {
    const cls = compact ? "btn-primary min-h-11 shrink-0 px-5" : "btn-primary w-full py-3";
    if (wallet === null) {
      return <Link href={loginHref} className={cls} data-testid={testId}>{tr("cfg.signIn")}</Link>;
    }
    if (insufficient) {
      return (
        <button type="button" className={cls} onClick={() => setTopUpOpen(true)} data-testid={testId} data-state="add-funds">
          <Wallet className="h-4 w-4 shrink-0" /> {compact ? tr("cfg.addFundsShort") : tr("cfg.addFunds", { price: formatMoney(missing, currency) })}
        </button>
      );
    }
    return (
      <button type="button" className={cls} disabled={placing || !!formError || overCap} onClick={checkout} data-testid={testId} data-state="deploy">
        {placing ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> : <Rocket className="h-4 w-4 shrink-0" />}
        {compact ? tr("cfg.deployShort") : tr("cfg.deploy", { price: formatMoney(quote.total, currency) })}
      </button>
    );
  }

  if (waitlisted) {
    return (
      <div className="min-w-0 space-y-6" data-testid="order-waitlist">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CapacityBadge capacity={capacity} lang={lang} />
        </div>
        <WaitlistForm capacity={capacity} lang={lang} />
      </div>
    );
  }

  return (
    <div className="grid gap-6 pb-24 lg:grid-cols-[1fr_360px] lg:pb-0">
      <div className="min-w-0 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CapacityBadge capacity={capacity} lang={lang} />
        </div>

        <Step n={1} title={showPackages ? tr("cfg.pkgStep") : tr("cfg.step1")}>
          {showPackages && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="package-cards" role="radiogroup" aria-label={tr("cfg.pkgStep")}>
              {data.packages.map((p) => {
                const soldOut = packageSoldOut(p, available);
                const selected = pkgId === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={soldOut}
                    onClick={() => setPkgId(p.id)}
                    data-testid={`package-card-${p.id}`}
                    data-soldout={soldOut}
                    className={cn("relative min-w-0 rounded-xl border p-4 text-start transition", selected ? "border-brand bg-brand/10" : "border-white/10 hover:bg-white/5", soldOut && "cursor-not-allowed opacity-50 hover:bg-transparent")}
                  >
                    <div className="truncate text-base font-bold text-white">{lang === "ar" && p.nameAr ? p.nameAr : p.name}</div>
                    {p.description && <div className="mt-0.5 line-clamp-2 text-xs text-zinc-400">{p.description}</div>}
                    <div className="mt-2 text-2xl font-black tabular-nums text-white" dir="ltr">
                      {formatMoney(p.priceMinor, currency)} <span className="text-xs font-medium text-zinc-500">{tr("cfg.perMonth")}</span>
                    </div>
                    <ul className="mt-3 space-y-1 text-xs text-zinc-300">
                      <li className="flex items-center gap-2"><MemoryStick className="h-3.5 w-3.5 shrink-0 text-brand" /><span className="tabular-nums" dir="ltr">{p.ramGb} GB RAM</span></li>
                      <li className="flex items-center gap-2"><Cpu className="h-3.5 w-3.5 shrink-0 text-brand" /><span className="tabular-nums" dir="ltr">{p.vcpu} vCPU</span></li>
                      <li className="flex items-center gap-2"><Users className="h-3.5 w-3.5 shrink-0 text-brand" /><span className="tabular-nums">{tr("cfg.pkgPlayers", { n: p.maxPlayers })}</span></li>
                      <li className="flex items-center gap-2"><HardDrive className="h-3.5 w-3.5 shrink-0 text-brand" /><span className="tabular-nums" dir="ltr">{p.storageGb} GB NVMe</span></li>
                    </ul>
                    {soldOut && <span className="badge mt-3 bg-amber-500/15 text-amber-300">{tr("cfg.pkgSoldOut")}</span>}
                    {selected && <span className="badge absolute -top-2 end-3 bg-brand text-zinc-950">{tr("cfg.pkgSelected")}</span>}
                  </button>
                );
              })}
            </div>
          )}
          {pkg && <CapacityGuidanceLine ram={pkg.ramGb} cfg={cfg} lang={lang} className="mt-4" />}
          {showSlider && (
            <div className={cn(showPackages && "mt-6 rounded-xl border p-4 transition", showPackages && (pkg ? "border-white/10" : "border-brand bg-brand/5"))} data-testid="custom-ram-section" onPointerDown={() => showPackages && setPkgId(null)}>
              {showPackages && (
                <>
                  <h3 className="font-bold text-white">{tr("cfg.customRam")}</h3>
                  <p className="mb-3 text-xs text-zinc-400">{tr("cfg.customRamHint")}</p>
                </>
              )}
              <RamSlider cfg={cfg} available={available} value={ram} onChange={(v) => { setPkgId(null); setRam(v); }} lang={lang} />
              {!pkg && <CapacityGuidanceLine ram={ram} cfg={cfg} lang={lang} className="mt-4" />}
              {available < cfg.maxRamGb && <p className="mt-3 text-xs text-zinc-500">{tr("cfg.poolLeft", { gb: available })}</p>}
            </div>
          )}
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
            {!nativeBedrock && <span className="mt-1.5 block text-xs text-zinc-500" data-testid="java-auto">{tr("cfg.javaAuto", { n: recommendedJava(version, SOFTWARE_CARDS[softwareKey].software) })}</span>}
          </label>
          {(matchingPresets.length > 0 || sizeChips.length > 0 || tierCards.length > 0) && (
            <>
              <span className="label mt-4">{tr("cfg.preset")}</span>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {tierCards.map((t) => (
                  <button
                    key={`tier-${t.key}`}
                    type="button"
                    onClick={() => { setPkgId(null); setRam(t.ramGb); }}
                    data-testid="tier-shortcut"
                    data-tier={t.key}
                    aria-pressed={!pkg && ram === t.ramGb}
                    className={cn("min-w-0 rounded-xl border p-3 text-start text-sm", !pkg && ram === t.ramGb ? "border-brand bg-brand/10" : "border-white/10 hover:bg-white/5")}
                  >
                    <div className="font-semibold text-white">{lang === "ar" ? t.labelAr : t.label}</div>
                    <div className="text-xs text-zinc-400">{lang === "ar" ? t.blurbAr : t.blurb}</div>
                    <div className="mt-0.5 text-xs tabular-nums text-zinc-500">{tr("cfg.tierMeta", { gb: t.ramGb, n: t.players })}</div>
                  </button>
                ))}
                <button type="button" onClick={() => setPresetId(null)} className={cn("rounded-xl border p-3 text-start text-sm", !presetId && !shortcutActive ? "border-brand bg-brand/10" : "border-white/10 hover:bg-white/5")}>
                  <div className="font-semibold text-white">⬜ {tr("cfg.presetBlank")}</div>
                </button>
                {matchingPresets.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setPresetId(p.id);
                      if (versions.includes(p.version)) setVersion(p.version);
                      if (showSlider && !pkg && p.recommendedRamGb > ram) setRam(clampRam(p.recommendedRamGb, cfg, available));
                    }}
                    className={cn("rounded-xl border p-3 text-start text-sm", presetId === p.id ? "border-brand bg-brand/10" : "border-white/10 hover:bg-white/5")}
                  >
                    <div className="font-semibold text-white">{p.icon} {p.name}</div>
                    <div className="text-xs text-zinc-400">{p.recommendedRamGb} GB+</div>
                  </button>
                ))}
                {sizeChips.map((c) => (
                  <button
                    key={`chip-${c.label}-${c.ramGb}`}
                    type="button"
                    onClick={() => { setPkgId(null); setRam(c.ramGb); }}
                    data-testid="size-shortcut"
                    className={cn("rounded-xl border p-3 text-start text-sm", !pkg && ram === c.ramGb ? "border-brand bg-brand/10" : "border-white/10 hover:bg-white/5")}
                  >
                    <div className="font-semibold text-white">{lang === "ar" && c.labelAr ? c.labelAr : c.label}</div>
                    <div className="text-xs text-zinc-400">{tr("cfg.sizeShortcut", { gb: c.ramGb })}</div>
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
            <div className="mt-1.5 min-h-5 text-xs" data-testid="server-name-status" data-state={nameStatus.state}>
              {nameStatus.state === "checking" && <span className="inline-flex items-center gap-1 text-zinc-400"><Loader2 className="h-3 w-3 animate-spin" /> {tr("cfg.checking")}</span>}
              {nameStatus.state === "ok" && <span className="inline-flex items-center gap-1 font-semibold text-emerald-400"><CheckCircle2 className="h-3.5 w-3.5" /> {tr("cfg.available")}</span>}
              {nameStatus.state === "bad" && <span className="inline-flex items-center gap-1 font-semibold text-red-400"><XCircle className="h-3.5 w-3.5" /> {nameStatus.reason}</span>}
            </div>
            <p className="mt-1 text-xs text-zinc-500">{tr("cfg.namePermanent")}</p>
          </label>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <button type="button" onClick={() => setAddressMode("shared")} className={cn("rounded-xl border p-4 text-start", addressMode === "shared" ? "border-brand bg-brand/10" : "border-white/10 hover:bg-white/5")}>
              <div className="flex items-center gap-2 font-semibold text-white"><Hash className="h-4 w-4" /> {tr("cfg.addrShared")}</div>
              <div className="mt-1 font-mono text-sm text-zinc-400" dir="ltr">{sharedIp}:25xxx</div>
            </button>
            <button type="button" onClick={() => setAddressMode("subdomain")} data-testid="address-subdomain" className={cn("rounded-xl border p-4 text-start", addressMode === "subdomain" ? "border-brand bg-brand/10" : "border-white/10 hover:bg-white/5")}>
              <div className="flex flex-wrap items-center gap-2 font-semibold text-white">
                <Globe className="h-4 w-4" /> {tr("cfg.addrSub")} -{" "}
                <span className="tabular-nums">{subFee > 0 ? tr("cfg.subFee", { price: formatMoney(subFee, currency) }) : tr("cfg.subFree")}</span>
              </div>
              <div className="mt-1 font-mono text-sm text-zinc-400" dir="ltr">yourname.{settings.domainSuffix}</div>
            </button>
          </div>
          <p className="mt-2 text-xs text-zinc-500">{tr("cfg.numericNote")}</p>
          <label className="mt-3 block" data-testid="port-choice">
            <span className="label">Preferred port <span className="font-normal text-zinc-500">(optional, {nativeBedrock ? "UDP 19130+" : "TCP 25600+"})</span></span>
            <input
              className="input w-full sm:w-48 tabular-nums"
              inputMode="numeric"
              dir="ltr"
              placeholder={nativeBedrock ? "e.g. 19170" : "e.g. 25610"}
              value={portInput}
              onChange={(e) => setPortInput(e.target.value.replace(/\D/g, "").slice(0, 5))}
              data-testid="port-input"
            />
            <div className="mt-1.5 min-h-5 text-xs" data-testid="port-status" data-state={portStatus.state}>
              {portStatus.state === "checking" && <span className="inline-flex items-center gap-1 text-zinc-400"><Loader2 className="h-3 w-3 animate-spin" /> Checking…</span>}
              {portStatus.state === "available" && <span className="inline-flex items-center gap-1 font-semibold text-emerald-400"><CheckCircle2 className="h-3.5 w-3.5" /> {sharedIp}:{portInput} is available</span>}
              {(portStatus.state === "in_use" || portStatus.state === "out_of_range") && <span className="inline-flex items-center gap-1 font-semibold text-red-400"><XCircle className="h-3.5 w-3.5" /> {portStatus.message}</span>}
              {portStatus.state === "idle" && <span className="text-zinc-500">Leave empty and we pick the next free port.</span>}
            </div>
          </label>
          {addressMode === "subdomain" && (
            <div className="mt-3">
              <div className="flex items-center overflow-hidden rounded-xl border border-white/10 bg-zinc-950/70 focus-within:border-brand" dir="ltr">
                <input
                  className="min-w-0 flex-1 bg-transparent px-3 py-2 font-mono text-sm outline-none"
                  value={subdomain}
                  onChange={(e) => setSubdomain(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
                  placeholder="myserver"
                  maxLength={24}
                  aria-label={tr("cfg.subdomainLabel")}
                  data-testid="subdomain-input"
                />
                <span className="border-l border-white/10 px-3 py-2 font-mono text-sm text-zinc-400">.{settings.domainSuffix}</span>
              </div>
              <div className="mt-1.5 min-h-5 text-xs" data-testid="subdomain-status" data-state={subStatus.state}>
                {subStatus.state === "checking" && <span className="inline-flex items-center gap-1 text-zinc-400"><Loader2 className="h-3 w-3 animate-spin" /> {tr("cfg.checking")}</span>}
                {subStatus.state === "ok" && <span className="inline-flex items-center gap-1 font-semibold text-emerald-400"><CheckCircle2 className="h-3.5 w-3.5" /> {tr("cfg.available")}</span>}
                {subStatus.state === "bad" && <span className="inline-flex items-center gap-1 font-semibold text-red-400"><XCircle className="h-3.5 w-3.5" /> {tr("cfg.taken")}{subStatus.reason ? `, ${subStatus.reason}` : ""}</span>}
              </div>
            </div>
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
              deployAction("deploy-button", false)
            ) : (
              <>
                <div className="flex items-center justify-between rounded-xl bg-white/5 px-3 py-2 text-sm" data-testid="wallet-balance">
                  <span className="inline-flex items-center gap-2 text-zinc-300"><Wallet className="h-4 w-4" /> {tr("cfg.wallet")}</span>
                  <span className={cn("font-mono font-semibold tabular-nums", insufficient ? "text-red-400" : "text-brand")} dir="ltr">{formatMoney(wallet, currency)}</span>
                </div>
                {deployAction("deploy-button", false)}
                <PolicyNotice className="text-center text-xs text-zinc-500" />
                {formError && <p className="text-center text-xs text-amber-400">{formError}</p>}
                {overCap && settings.maxOrderAmount !== null && <p className="text-center text-xs text-amber-400">{tr("cfg.orderLimit", { max: formatMoney(settings.maxOrderAmount, currency) })}</p>}
              </>
            )}
            <p className="text-center text-[11px] text-zinc-500">{tr("cfg.walletOnly")}</p>
          </div>
        </Step>
      </div>

      <aside className="lg:sticky lg:top-20 lg:self-start">
        <OrderSummaryCard
          cfg={cfg}
          ram={specRam}
          currency={currency}
          lang={lang}
          lines={extraLines}
          available={available}
          extras={extras}
          onExtrasChange={setExtras}
          isAdmin={isAdmin}
          hideGuidance
          total={quote.total}
          override={pkg ? { vcpu: pkg.vcpu, nvmeGb: pkg.storageGb, maxPlayers: pkg.maxPlayers, monthlyMinor: pkg.priceMinor, label: lang === "ar" && pkg.nameAr ? pkg.nameAr : pkg.name } : undefined}
        >
          <span className="sr-only" data-testid="summary-spec" data-vcpu={pkg ? pkg.vcpu : vcpuFor(ram, cfg.vcpuTiers)} data-nvme={pkg ? pkg.storageGb : nvmeFor(ram, cfg)} />
        </OrderSummaryCard>
      </aside>
      {!barHidden && (
        <div
          className="fixed inset-x-0 bottom-0 z-30 border-t border-white/10 bg-zinc-950/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur lg:hidden"
          data-testid="mobile-deploy-bar"
        >
          <div className="mx-auto flex max-w-xl items-center gap-3">
            <div className="min-w-0 flex-1">
              <div className="truncate text-lg font-black leading-tight tabular-nums text-white" dir="ltr" data-testid="mobile-bar-price">
                {formatMoney(quote.total, currency)} <span className="text-xs font-medium text-zinc-500">{quote.discount > 0 ? tr("cfg.dueToday") : tr("cfg.perMonth")}</span>
              </div>
              {formError && <div className="truncate text-[11px] text-amber-400">{formError}</div>}
            </div>
            {deployAction("deploy-button-mobile", true)}
          </div>
        </div>
      )}
      <TopUpModal
        open={topUpOpen}
        onClose={() => setTopUpOpen(false)}
        initialAmount={topUpAmount}
        config={{
          currency,
          minTopUp: settings.minTopUp,
          gateways: settings.gateways,
          sandbox: settings.sandbox,
          maxWalletCap: settings.maxWalletCap,
          maxOrderAmount: settings.maxOrderAmount,
          balance: wallet ?? undefined,
        }}
      />
    </div>
  );
}
