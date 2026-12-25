"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Check, CheckCircle2, Globe, Hash, Loader2, Rocket, Tag, Wallet, XCircle } from "lucide-react";
import type { StoreData } from "@/lib/store-types";
import { computeQuote, type PromoLike } from "@/lib/pricing";
import { formatMoney, toMajor } from "@/lib/money";
import { clampRam, monthlyPriceMinor, vcpuFor, nvmeFor, type SoftwareKey } from "@/lib/plan-config";
import { NO_EXTRAS, builderBreakdown, type BuilderExtras } from "@/lib/builder-limits";
import { packageSoldOut, packagesEnabled, sliderEnabled, type StorePackage } from "@/lib/packages";
import { orderAvailability } from "@/lib/order-availability";
import { GAME_SERVER_KEYS, PROXY_KEYS, SOFTWARE_CARDS, softwareKeyFor, versionsForKey } from "@/lib/plan-software";
import { VersionPicker } from "@/components/version-picker";
import type { StorePreset } from "@/lib/store-types";
import { translate } from "@/lib/i18n-dict";
import { cn } from "@/lib/utils";
import { CapacityBadge } from "@/components/storefront/capacity-badge";
import { HostingStrip } from "@/components/order/hosting-strip";
import { WaitlistForm } from "@/components/storefront/waitlist-form";
import { RamSlider, visibleWorkloadChips, OrderSummaryCard, CapacityGuidanceLine, type SummaryLine } from "@/components/order/ram-picker";
import { tierShortcutsExcluding } from "@/lib/tier-shortcuts";
import { recommendedJava } from "@/lib/java";
import { TopUpModal } from "@/components/wallet/topup-modal";
import { useToast } from "@/components/ui/toast";
import { validateSubdomain } from "@/lib/subdomain-rules";
import { slugFromName } from "@/lib/server-slug";
import { PolicyNotice } from "@/components/policy-page";
import { portStatusFromServer } from "@/lib/port-choice";
import type { ClientPortPool } from "@/lib/ports";
import { localizePortMessage } from "@/lib/port-message-i18n";
import { limitLabel, localizeCheckoutMessage } from "@/lib/checkout-message-i18n";
import { checkPort, checkServerName, checkSubdomain, placeOrder, validatePromo } from "@/actions/order";

/** Renders `text` with its `{token}` placeholder swapped for `value`, isolated LTR so Latin runs and numbers keep their order inside Arabic. */
function withLtr(text: string, token: string, value: string) {
  const [before, after = ""] = text.split(`{${token}}`);
  return <>{before}<bdi dir="ltr">{value}</bdi>{after}</>;
}

export type OrderInitial = { ramGb?: number; software?: string; version?: string; presetId?: string; name?: string };

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="card" data-testid={`order-step-${n}`}>
      <header className="flex items-center gap-3 border-b border-border-subtle px-4 py-3.5 sm:px-5">
        <span className="num flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-border-strong bg-bg-inset text-xs font-semibold text-text-primary">{n}</span>
        <h2 className="font-semibold text-text-primary">{title}</h2>
      </header>
      <div className="p-4 sm:p-5">{children}</div>
    </section>
  );
}

/** A thin labelled group inside a step: hairline above, small uppercase label, no extra box. */
function Group({ label, children, first }: { label: string; children: ReactNode; first?: boolean }) {
  return (
    <div className={cn(!first && "mt-5 border-t border-border-subtle pt-5")}>
      <div className="eyebrow mb-3">{label}</div>
      {children}
    </div>
  );
}

const tile = (on: boolean) => cn("min-h-12 min-w-0 rounded-xl border p-3 text-start transition", on ? "border-accent-primary bg-accent-muted" : "border-border-subtle bg-bg-elevated hover:border-border-strong");

/** Keys the start-from grid uses for the single selected tile. */
function presetKeyOf(p: StorePreset): SoftwareKey | null {
  return softwareKeyFor(p.software, p.edition);
}

export function OrderWizard({
  data,
  wallet,
  sharedIp,
  portPool,
  initial,
  loginHref,
  view = "all",
  isAdmin = false,
  walletCap,
}: {
  data: StoreData;
  wallet: number | null;
  sharedIp: string;
  /** Customer port pool (server-resolved, plain numbers): lets anonymous visitors get range feedback without a server call */
  portPool: ClientPortPool;
  initial: OrderInitial;
  loginHref: string;
  /** "plans" shows preset packages only, "custom" the RAM slider only, "all" both (the /order page) */
  view?: "all" | "plans" | "custom";
  /** ADMIN viewers get the admin caps in the builder (server re-checks the role on every order) */
  isAdmin?: boolean;
  /** The signed-in customer's effective wallet cap (minor units; null = unlimited). undefined = fall back to the global `settings.maxWalletCap`. */
  walletCap?: number | null;
}) {
  const router = useRouter();
  const toast = useToast();
  const lang = data.lang ?? "en";
  const tr = (k: string, v?: Record<string, string | number>) => translate(lang, k, v);
  /** server-side reasons and errors are English; known ones are mapped to dictionary keys here */
  const lm = (m: string) => localizeCheckoutMessage(m, lang);
  const { settings, capacity, planConfig: cfg } = data;
  const currency = settings.currency;
  const available = capacity.remainingRamGb;

  const initialPreset = data.presets.find((p) => p.id === initial.presetId);
  const presetKey = initialPreset ? softwareKeyFor(initialPreset.software, initialPreset.edition) : null;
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
  const [portStatus, setPortStatus] = useState<{ state: "idle" | "checking" | "signin" | "available" | "in_use" | "out_of_range"; message?: string }>({ state: "idle" });
  const [subdomain, setSubdomain] = useState("");
  const [nameStatus, setNameStatus] = useState<{ state: "idle" | "checking" | "ok" | "bad"; slug?: string; reason?: string }>({ state: "idle" });
  const [subStatus, setSubStatus] = useState<{ state: "idle" | "checking" | "ok" | "bad"; reason?: string }>({ state: "idle" });
  const [promoInput, setPromoInput] = useState("");
  const [promo, setPromo] = useState<PromoLike | null>(null);
  const [topUpOpen, setTopUpOpen] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [blankPicked, setBlankPicked] = useState(false);

  const subFee = cfg.customSubdomainPriceQar * 100;
  const proxySelected = PROXY_KEYS.includes(softwareKey);
  const sizeChips = showSlider ? visibleWorkloadChips(cfg, available) : [];
  // tier shortcuts fill the same "Start from" picker; sizes an admin chip already offers are skipped so no size shows twice
  const tierCards = showSlider ? tierShortcutsExcluding(cfg, available, sizeChips) : [];
  // every game preset whose software this shop sells; picking one also switches the software.
  // A Bedrock selection (native or Geyser) keeps its software, so presets are hidden there unless one is already picked.
  const bedrockSelected = SOFTWARE_CARDS[softwareKey].bedrockEnabled || SOFTWARE_CARDS[softwareKey].software === "BEDROCK";
  const startPresets = bedrockSelected && !presetId ? [] : data.presets.filter((p) => {
    const k = presetKeyOf(p);
    return !!k && allowed.includes(k);
  });
  // exactly one tile looks selected: a package (none), a game preset, an explicit Blank pick, the tier / size shortcut matching the RAM, otherwise Blank
  const tierHit = !pkg ? tierCards.find((t) => t.ramGb === ram) : undefined;
  const chipHit = !pkg ? sizeChips.findIndex((c) => c.ramGb === ram) : -1;
  const selectedStart = pkg ? null : presetId ? `preset:${presetId}` : blankPicked ? "blank" : tierHit ? `tier:${tierHit.key}` : chipHit >= 0 ? `chip:${chipHit}` : "blank";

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
  const signedIn = wallet !== null;
  const nativeBedrock = !SOFTWARE_CARDS[softwareKey].bedrockEnabled && SOFTWARE_CARDS[softwareKey].software === "BEDROCK";
  // live port availability
  useEffect(() => {
    if (!portInput) {
      setPortStatus({ state: "idle" });
      return;
    }
    const edition = nativeBedrock ? "BEDROCK" : "JAVA";
    if (!signedIn) {
      // Anonymous: never call the server action (auth-gated); validate the range locally, availability is confirmed at checkout.
      setPortStatus(portStatusFromServer(null, false, { edition, port: Number(portInput) }, portPool));
      return;
    }
    setPortStatus({ state: "checking" });
    let stale = false;
    const timer = setTimeout(async () => {
      const res = await checkPort(edition, Number(portInput)).catch(() => null);
      if (stale) return;
      setPortStatus(portStatusFromServer(res, true, { edition, port: Number(portInput) }, portPool));
    }, 350);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [portInput, nativeBedrock, signedIn, portPool]);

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
    const builderExtra = pkg ? [] : builderBreakdown(cfg, ram, available, { isAdmin, extras }).rows.filter((r) => r.id !== "ram" && r.subtotal > 0).map((r) => ({ label: `${limitLabel(lang, r.id, r.label)} × ${r.extraQty}`, amount: r.subtotal }));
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
    (nameStatus.state !== "ok" ? (nameStatus.state === "bad" && nameStatus.reason ? lm(nameStatus.reason) : tr("cfg.fixName")) : null) ??
    (addressMode === "subdomain" && subStatus.state !== "ok" ? tr("cfg.fixSub") : null) ??
    (portInput && portStatus.state !== "available" && portStatus.state !== "signin" ? (portStatus.state === "checking" ? tr("cfg.portChecking") : portStatus.message ? localizePortMessage(portStatus.message, lang) : tr("cfg.portChoose")) : null);
  const topUpAmount = Math.max(Math.ceil(toMajor(missing) * 100) / 100, toMajor(settings.minTopUp));

  // The sticky mobile bar steps aside while the in-page checkout (or the site footer) is on screen, so two deploy buttons never sit side by side.
  const [barHidden, setBarHidden] = useState(false);
  useEffect(() => {
    const targets = [document.querySelector('[data-testid="order-checkout"]'), document.querySelector("footer")].filter((el): el is Element => !!el);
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
    // proxies always run the newest build; between game servers the version picker keeps the version when the new list has it
    if (PROXY_KEYS.includes(key)) setVersion(list.includes("latest") ? "latest" : list[0]);
    else if (PROXY_KEYS.includes(softwareKey)) setVersion(list[0]);
    setPresetId(null);
  }

  function pickPreset(p: StorePreset) {
    const key = presetKeyOf(p);
    if (!key) return;
    const list = versionsForKey(key);
    setSoftwareKey(key);
    setVersion(list.includes(p.version) ? p.version : list[0]);
    setPresetId(p.id);
    setBlankPicked(false);
    if (showSlider && !pkg && p.recommendedRamGb > ram) setRam(clampRam(p.recommendedRamGb, cfg, available));
  }

  async function applyPromo() {
    if (!promoInput.trim()) return;
    const res = await validatePromo(promoInput);
    if (res.ok && res.data) {
      setPromo(res.data);
      toast("success", tr("cfg.promoApplied", { code: res.data.code }));
    } else if (!res.ok) {
      setPromo(null);
      toast("error", lm(res.error));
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
      toast("success", res.message ?? tr("cfg.ordered"));
      router.push(`/dashboard/servers/${res.data.serverId}?welcome=1`);
      router.refresh();
    } else if (!res.ok) toast("error", lm(res.error));
  }

  /** The primary action for the current state; the in-page button and the sticky mobile bar share it so they never drift apart. */
  function deployAction(testId: string, compact: boolean) {
    const cls = compact ? "btn-primary min-h-11 shrink-0 whitespace-nowrap px-5" : "btn-primary min-h-12 w-full py-3";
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
        <HostingStrip region={data.hosting?.region} backups={data.planConfig.backupSlotsIncluded > 0} lang={lang} />
        <WaitlistForm lang={lang} />
      </div>
    );
  }

  const stepIdentity = showSlider ? 3 : 2;
  // the Java badge sits with the hardware step when there is one, otherwise next to the version picker
  const javaBadge = nativeBedrock ? null : (
    <span className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-bg-inset px-2.5 py-1.5 text-xs text-text-secondary" data-testid="java-auto">
      <Check className="h-3.5 w-3.5 text-text-primary" />
      {tr("cfg.javaAuto", { n: recommendedJava(version, SOFTWARE_CARDS[softwareKey].software) })}
    </span>
  );

  return (
    <div className="grid gap-5 pb-24 lg:grid-cols-[minmax(0,1fr)_360px] lg:pb-0">
      <div className="min-w-0 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CapacityBadge capacity={capacity} lang={lang} />
        </div>
        <HostingStrip region={data.hosting?.region} backups={data.planConfig.backupSlotsIncluded > 0} lang={lang} />

        <Step n={1} title={showPackages ? tr("cfg.pkgStep") : tr("cfg.s1")}>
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
                    className={cn("relative flex min-h-12 min-w-0 flex-col rounded-xl border p-4 text-start transition", selected ? "border-accent-primary bg-accent-muted" : "border-border-subtle bg-bg-elevated hover:border-border-strong", soldOut && "cursor-not-allowed opacity-50 hover:border-border-subtle")}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 break-words font-semibold text-text-primary"><bdi>{lang === "ar" && p.nameAr ? p.nameAr : p.name}</bdi></div>
                      {selected && <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent-primary text-accent-text" aria-label={tr("cfg.pkgSelected")}><Check className="h-3 w-3" /></span>}
                    </div>
                    {p.description && <div className="mt-0.5 line-clamp-2 text-xs text-text-secondary"><bdi>{p.description}</bdi></div>}
                    <div className="mt-3 flex flex-wrap items-baseline gap-x-1.5">
                      <bdi dir="ltr" className="num font-mono text-2xl font-semibold text-text-primary">{formatMoney(p.priceMinor, currency)}</bdi>
                      <span className="text-xs text-text-secondary">{tr("cfg.perMonth")}</span>
                    </div>
                    <ul className="num mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 border-t border-border-subtle pt-3 text-xs text-text-secondary">
                      <li><bdi dir="ltr" className="font-mono font-semibold text-text-primary">{p.ramGb} GB</bdi> RAM</li>
                      <li><bdi dir="ltr" className="font-mono font-semibold text-text-primary">{p.vcpu}</bdi> vCPU</li>
                      <li><bdi dir="ltr" className="font-mono font-semibold text-text-primary">{p.storageGb} GB</bdi> NVMe</li>
                      <li className="font-sans"><span className="font-semibold text-text-primary">{withLtr(tr("cfg.pkgPlayers", { n: "{n}" }), "n", String(p.maxPlayers))}</span></li>
                    </ul>
                    {soldOut && <span className="badge mt-3 self-start bg-status-pending/15 text-status-pending">{tr("cfg.pkgSoldOut")}</span>}
                  </button>
                );
              })}
            </div>
          )}
          {pkg && <CapacityGuidanceLine ram={pkg.ramGb} cfg={cfg} lang={lang} className="mt-4" />}
          {showSlider && (
            <div className={cn(showPackages && "mt-5 border-t border-border-subtle pt-5")} role="group" aria-label={tr("cfg.preset")}>
              {showPackages && <div className="eyebrow mb-3">{tr("cfg.customRam")}</div>}
              <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">
                <button type="button" onClick={() => { setPresetId(null); setBlankPicked(true); }} aria-pressed={selectedStart === "blank"} data-testid="start-blank" className={tile(selectedStart === "blank")}>
                  <div className="font-semibold text-text-primary">{tr("cfg.presetBlank")}</div>
                  <div className="mt-0.5 text-xs text-text-secondary">{tr("cfg.blankHint")}</div>
                </button>
                {tierCards.map((t) => (
                  <button
                    key={`tier-${t.key}`}
                    type="button"
                    onClick={() => { setPkgId(null); setRam(t.ramGb); setPresetId(null); setBlankPicked(false); }}
                    data-testid="tier-shortcut"
                    data-tier={t.key}
                    aria-pressed={selectedStart === `tier:${t.key}`}
                    className={tile(selectedStart === `tier:${t.key}`)}
                  >
                    <div className="font-semibold text-text-primary">{lang === "ar" ? t.labelAr : t.label}</div>
                    <div className="mt-0.5 text-xs leading-snug text-text-secondary"><bdi>{lang === "ar" ? t.blurbAr : t.blurb}</bdi></div>
                    <div className="num mt-1.5 text-xs text-text-primary">{tr("cfg.tierMeta", { gb: t.ramGb, n: t.players })}</div>
                  </button>
                ))}
                {sizeChips.map((c, i) => (
                  <button
                    key={`chip-${c.label}-${c.ramGb}`}
                    type="button"
                    onClick={() => { setPkgId(null); setRam(c.ramGb); setPresetId(null); setBlankPicked(false); }}
                    data-testid="size-shortcut"
                    aria-pressed={selectedStart === `chip:${i}`}
                    className={tile(selectedStart === `chip:${i}`)}
                  >
                    <div className="font-semibold text-text-primary">{lang === "ar" && c.labelAr ? c.labelAr : c.label}</div>
                    <div className="num mt-1.5 text-xs text-text-primary">{tr("cfg.sizeShortcut", { gb: c.ramGb })}</div>
                  </button>
                ))}
                {startPresets.map((p) => (
                  <button key={p.id} type="button" onClick={() => pickPreset(p)} aria-pressed={selectedStart === `preset:${p.id}`} className={tile(selectedStart === `preset:${p.id}`)}>
                    <div className="flex min-w-0 items-start gap-2 font-semibold text-text-primary"><span aria-hidden>{p.icon}</span><span className="min-w-0 break-words leading-tight"><bdi>{p.name}</bdi></span></div>
                    <div className="num mt-1.5 text-xs text-text-primary">{p.recommendedRamGb} GB+</div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </Step>

        {showSlider && (
          <Step n={2} title={tr("cfg.s2")}>
            <div data-testid="custom-ram-section" onPointerDown={() => showPackages && setPkgId(null)}>
              <RamSlider cfg={cfg} available={available} value={ram} onChange={(v) => { setPkgId(null); setRam(v); setBlankPicked(false); }} lang={lang} />
              {!pkg && <CapacityGuidanceLine ram={ram} cfg={cfg} lang={lang} className="mt-5" />}
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                {javaBadge}
                {available < cfg.maxRamGb && <p className="text-xs text-text-secondary">{tr("cfg.poolLeft", { gb: available })}</p>}
              </div>
            </div>
          </Step>
        )}

        <Step n={stepIdentity} title={tr("cfg.s3")}>
          <Group label={tr("cfg.name")} first>
            <label className="block">
              <span className="sr-only">{tr("cfg.name")}</span>
              <input className="input min-h-11" value={name} onChange={(e) => setName(e.target.value)} placeholder={tr("cfg.namePh")} maxLength={40} data-testid="server-name" />
              <div className="mt-1.5 min-h-5 text-xs" data-testid="server-name-status" data-state={nameStatus.state}>
                {nameStatus.state === "checking" && <span className="inline-flex items-center gap-1 text-text-secondary"><Loader2 className="h-3 w-3 animate-spin" /> {tr("cfg.checking")}</span>}
                {nameStatus.state === "ok" && <span className="inline-flex items-center gap-1 font-semibold text-text-primary"><CheckCircle2 className="h-3.5 w-3.5" /> {tr("cfg.available")}</span>}
                {nameStatus.state === "bad" && <span className="inline-flex items-center gap-1 font-semibold text-status-offline"><XCircle className="h-3.5 w-3.5" /> {lm(nameStatus.reason ?? "")}</span>}
              </div>
              <p className="mt-1 text-xs text-text-secondary">{tr("cfg.namePermanent")}</p>
            </label>
          </Group>

          <Group label={tr("cfg.software")}>
            {([
              { id: "games", label: tr("cfg.groupGames"), keys: GAME_SERVER_KEYS },
              { id: "proxies", label: tr("cfg.groupProxies"), keys: PROXY_KEYS },
            ] as const).map((g) => {
              // Proxies that the shop has not enabled stay visible as locked previews (allowedSoftware is a global setting).
              const keys = g.id === "proxies" ? g.keys : g.keys.filter((k) => allowed.includes(k));
              if (!keys.length) return null;
              return (
                <div key={g.id} className="mb-3 last:mb-0" data-testid={`software-group-${g.id}`}>
                  <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-text-secondary">{g.label}</div>
                  <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">
                    {keys.map((key) => {
                      const locked = !allowed.includes(key);
                      return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => !locked && pickSoftware(key)}
                        disabled={locked}
                        aria-disabled={locked}
                        data-testid={`software-${key}`}
                        aria-pressed={!locked && softwareKey === key}
                        className={`${tile(!locked && softwareKey === key)} ${locked ? "cursor-not-allowed opacity-60" : ""}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-text-primary">{tr(`sw.${key}`)}</span>
                          {SOFTWARE_CARDS[key].recommended && <span className="badge shrink-0 border border-border-strong bg-bg-inset text-text-primary">{tr("cfg.recommended")}</span>}
                        </div>
                        <div className="mt-0.5 text-xs leading-snug text-text-secondary">{tr(`sw.${key}.d`)}</div>
                        {PROXY_KEYS.includes(key) && (
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            <span className="badge border border-border-subtle bg-bg-inset text-text-secondary">{tr("cfg.requiresBackend")}</span>
                            {locked && <span className="badge border border-border-strong bg-bg-inset text-text-primary" title={tr("cfg.proxyLocked")}>{tr("cfg.proxyLocked")}</span>}
                          </div>
                        )}
                      </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
            {proxySelected && (
              <p className="mt-3 rounded-xl border border-status-pending/40 bg-status-pending/10 px-3 py-2 text-sm text-text-primary" data-testid="proxy-warning">{tr("cfg.proxyWarn")}</p>
            )}
            <div className="mt-3 flex flex-wrap items-end gap-3">
              {proxySelected && SOFTWARE_CARDS[softwareKey].software === "BUNGEECORD" ? (
                <p className="text-sm text-text-secondary" data-testid="proxy-version-note">{tr("cfg.proxyVersion")}</p>
              ) : (
                <div className="space-y-1">
                  {proxySelected && <p className="text-sm text-text-secondary" data-testid="proxy-version-note">{tr("cfg.proxyVelocityVersion")}</p>}
                  <VersionPicker software={SOFTWARE_CARDS[softwareKey].software} value={version} onChange={setVersion} label={tr("cfg.version")} lang={lang} />
                </div>
              )}
              {!showSlider && javaBadge}
            </div>
          </Group>

          <Group label={tr("cfg.address")}>
            <div className="grid gap-2 md:grid-cols-2">
              <button type="button" onClick={() => setAddressMode("shared")} aria-pressed={addressMode === "shared"} className={tile(addressMode === "shared")}>
                <div className="flex items-center gap-2 font-semibold text-text-primary"><Hash className="h-4 w-4 text-text-secondary" /> {tr("cfg.addrShared")}</div>
                <div className="num mt-1 break-all text-sm text-text-secondary" dir="ltr">{sharedIp}:25xxx</div>
              </button>
              <button type="button" onClick={() => setAddressMode("subdomain")} data-testid="address-subdomain" aria-pressed={addressMode === "subdomain"} className={tile(addressMode === "subdomain")}>
                <div className="flex flex-wrap items-center gap-x-2 font-semibold text-text-primary">
                  <Globe className="h-4 w-4 text-text-secondary" /> {tr("cfg.addrSub")}
                  <span className="num font-mono text-xs font-medium text-text-primary">{subFee > 0 ? tr("cfg.subFee", { price: formatMoney(subFee, currency) }) : tr("cfg.subFree")}</span>
                </div>
                <div className="num mt-1 break-all text-sm text-text-secondary" dir="ltr">yourname.{settings.domainSuffix}</div>
              </button>
            </div>
            <p className="mt-2 text-xs text-text-secondary">{tr("cfg.numericNote")}</p>
            {addressMode === "subdomain" && (
              <div className="mt-3">
                <div className="flex items-center overflow-hidden rounded-xl border border-border-subtle bg-bg-inset focus-within:border-accent-primary" dir="ltr">
                  <input
                    className="num min-h-11 min-w-0 flex-1 bg-transparent px-3 py-2 text-sm outline-none"
                    value={subdomain}
                    onChange={(e) => setSubdomain(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
                    placeholder="myserver"
                    maxLength={24}
                    aria-label={tr("cfg.subdomainLabel")}
                    data-testid="subdomain-input"
                  />
                  <span className="num border-l border-border-subtle px-3 py-2 text-sm text-text-secondary">.{settings.domainSuffix}</span>
                </div>
                <div className="mt-1.5 min-h-5 text-xs" data-testid="subdomain-status" data-state={subStatus.state}>
                  {subStatus.state === "checking" && <span className="inline-flex items-center gap-1 text-text-secondary"><Loader2 className="h-3 w-3 animate-spin" /> {tr("cfg.checking")}</span>}
                  {subStatus.state === "ok" && <span className="inline-flex items-center gap-1 font-semibold text-text-primary"><CheckCircle2 className="h-3.5 w-3.5" /> {tr("cfg.available")}</span>}
                  {subStatus.state === "bad" && <span className="inline-flex items-center gap-1 font-semibold text-status-offline"><XCircle className="h-3.5 w-3.5" /> {subStatus.reason ? tr("cfg.takenWhy", { reason: lm(subStatus.reason) }) : tr("cfg.taken")}</span>}
                </div>
              </div>
            )}
            <label className="mt-3 block" data-testid="port-choice">
              <span className="label">{tr("cfg.portLabel")} <span className="font-normal normal-case text-text-secondary">{withLtr(tr("cfg.portOpt"), "hint", nativeBedrock ? "UDP 19130+" : "TCP 25600+")}</span></span>
              <input
                className="input num min-h-11 w-full sm:w-48"
                inputMode="numeric"
                dir="ltr"
                placeholder={tr("cfg.eg", { n: nativeBedrock ? 19170 : 25610 })}
                value={portInput}
                onChange={(e) => setPortInput(e.target.value.replace(/\D/g, "").slice(0, 5))}
                data-testid="port-input"
              />
              <div className="mt-1.5 min-h-5 text-xs" data-testid="port-status" data-state={portStatus.state} aria-live="polite">
                {portStatus.state === "signin" && <span className="text-text-secondary">{tr("cfg.portSignIn")}</span>}
                {portStatus.state === "checking" && <span className="inline-flex items-center gap-1 text-text-secondary"><Loader2 className="h-3 w-3 animate-spin" /> {tr("cfg.checking")}</span>}
                {portStatus.state === "available" && <span className="inline-flex items-center gap-1 font-semibold text-text-primary"><CheckCircle2 className="h-3.5 w-3.5" /> {withLtr(tr("cfg.portAvail"), "addr", `${sharedIp}:${portInput}`)}</span>}
                {(portStatus.state === "in_use" || portStatus.state === "out_of_range") && <span className="inline-flex items-center gap-1 font-semibold text-status-offline"><XCircle className="h-3.5 w-3.5" /> {portStatus.message ? localizePortMessage(portStatus.message, lang) : ""}</span>}
                {portStatus.state === "idle" && <span className="text-text-secondary">{tr("cfg.portIdle")}</span>}
              </div>
            </label>
          </Group>

          <Group label={tr("cfg.promo")}>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Tag className="absolute start-3 top-3.5 h-4 w-4 text-text-secondary" />
                <input className="input num min-h-11 ps-9 uppercase" value={promoInput} onChange={(e) => setPromoInput(e.target.value)} placeholder={tr("cfg.promo")} aria-label={tr("cfg.promo")} />
              </div>
              <button className="btn-ghost min-h-11" onClick={applyPromo} type="button">{tr("cfg.apply")}</button>
            </div>
            {wallet !== null && (
              <div className="card-2 mt-3 flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm" data-testid="wallet-balance">
                <span className="inline-flex items-center gap-2 text-text-secondary"><Wallet className="h-4 w-4" /> {tr("cfg.wallet")}</span>
                <span className="flex items-center gap-3">
                  <span className={cn("num font-semibold", insufficient ? "text-status-offline" : "text-text-primary")} dir="ltr">{formatMoney(wallet, currency)}</span>
                  <button type="button" className="btn-ghost btn-sm min-h-9" onClick={() => setTopUpOpen(true)}>{tr("cfg.addFundsShort")}</button>
                </span>
              </div>
            )}
          </Group>
        </Step>
      </div>

      <aside className="min-w-0 lg:sticky lg:top-20 lg:self-start" data-testid="order-checkout">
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
          <p className="text-xs text-text-secondary">{tr("cfg.renews", { price: formatMoney(quote.subtotal, currency) })}</p>
          {wallet === null ? (
            deployAction("deploy-button", false)
          ) : (
            <>
              {deployAction("deploy-button", false)}
              {formError && <p className="text-center text-xs leading-snug text-status-pending">{formError}</p>}
              {overCap && settings.maxOrderAmount !== null && <p className="text-center text-xs text-status-pending">{tr("cfg.orderLimit", { max: formatMoney(settings.maxOrderAmount, currency) })}</p>}
              <PolicyNotice className="text-center text-xs text-text-secondary" lang={lang} />
            </>
          )}
          <p className="text-center text-[11px] text-text-secondary">{tr("cfg.walletOnly")}</p>
        </OrderSummaryCard>
      </aside>
      {!barHidden && (
        <div
          className="fixed inset-x-0 bottom-0 z-30 border-t border-border-subtle bg-bg-canvas px-4 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:hidden"
          data-testid="mobile-deploy-bar"
        >
          {formError && <p className="mx-auto mb-2 max-w-xl text-xs leading-snug text-status-pending">{formError}</p>}
          <div className="mx-auto flex max-w-xl items-center justify-between gap-3">
            <div className="shrink-0 leading-tight" data-testid="mobile-bar-price">
              <div className="num whitespace-nowrap text-xl font-semibold text-text-primary" dir="ltr">{formatMoney(quote.total, currency)}</div>
              <div className="whitespace-nowrap text-[11px] text-text-secondary">{quote.discount > 0 ? tr("cfg.dueToday") : tr("cfg.perMonth")}</div>
            </div>
            {deployAction("deploy-button-mobile", true)}
          </div>
        </div>
      )}
      <TopUpModal
        storefront
        open={topUpOpen}
        onClose={() => setTopUpOpen(false)}
        initialAmount={topUpAmount}
        lang={lang}
        config={{
          currency,
          minTopUp: settings.minTopUp,
          gateways: settings.gateways,
          sandbox: settings.sandbox,
          maxWalletCap: walletCap !== undefined ? walletCap : settings.maxWalletCap,
          maxOrderAmount: settings.maxOrderAmount,
          balance: wallet ?? undefined,
        }}
      />
    </div>
  );
}
