"use client";

import { useState } from "react";
import { Check, Copy, ExternalLink, Landmark, Loader2, MessageCircle, Ticket } from "lucide-react";
import { createTopupRequestAction, openTopupWebsiteTicketAction, type CreatedTopupRequest, type TopupWebsiteTicket } from "@/actions/topup-requests";
import { useAction } from "@/components/ui/use-action";
import { TimeAgo } from "@/components/time-ago";
import { discordTicketMessage, supportTicketUrl, TOPUP_METHODS, type TopupMethodKey } from "@/lib/topup-request";
import { formatMoney } from "@/lib/money";
import { translate, type Lang } from "@/lib/i18n-dict";
import { amountInputToMinor, headroomState, walletHeadroom } from "@/lib/wallet-headroom";
import { cn } from "@/lib/utils";

export type RecentTopup = { id: string; code: string; amount: number | null; method: TopupMethodKey; status: "PENDING" | "APPROVED" | "REJECTED"; createdAt: string; /** BILLING website ticket already opened for this request, if any */ ticketId?: number | null };

const STATUS_STYLE = {
  PENDING: "border-status-pending bg-bg-inset text-status-pending",
  APPROVED: "border-status-online bg-bg-inset text-status-online",
  REJECTED: "border-status-offline bg-bg-inset text-status-offline",
} as const;

/** Violet primary button, white text. It is a solid fill, so reduced transparency needs no fallback (the translucent card fills turn solid through the :root tokens in globals.css). */
export const GOLD_GLASS_CLASS = "bg-accent-primary hover:bg-accent-strong text-accent-text border border-accent-primary transition-[opacity,background-color,border-color] duration-150 disabled:cursor-not-allowed disabled:opacity-50";

/** Soft violet focus for the top-up card only. Important (`!`) because the global :focus-visible outline is unlayered and `.input` sets a white ring/border; the outline keeps a visible indicator for keyboard users. */
export const TOPUP_BUTTON_FOCUS_CLASS = "focus-visible:ring-2 focus-visible:ring-accent-fg focus-visible:outline-accent-fg!";
export const TOPUP_FOCUS_CLASS = "focus:border-accent-primary! focus:ring-2 focus:ring-accent-fg! focus-visible:outline-accent-fg!";

const websiteTicketButtonClass = (selected: boolean) => selected
  ? "w-full rounded-xl px-4 py-2.5 text-sm font-medium bg-accent-muted text-text-primary border border-accent-primary transition-[opacity,background-color,border-color] duration-150 disabled:cursor-not-allowed disabled:opacity-50"
  : cn("w-full rounded-xl px-4 py-2.5 text-sm font-medium", GOLD_GLASS_CLASS);
const discordTicketButtonClass = (selected: boolean) => selected
  ? "w-full rounded-xl px-4 py-2.5 text-sm font-medium bg-accent-muted text-text-primary border border-accent-primary transition-[opacity,background-color,border-color] duration-150 disabled:cursor-not-allowed disabled:opacity-50"
  : "w-full rounded-xl px-4 py-2.5 text-sm font-medium bg-bg-inset text-text-secondary hover:bg-bg-elevated border border-border-subtle transition-[opacity,background-color,border-color] duration-150 disabled:cursor-not-allowed disabled:opacity-50";
const copyDiscordMessageButtonClass = "w-full rounded-xl px-3 py-2 text-xs font-medium text-text-secondary hover:text-text-primary bg-bg-inset hover:bg-bg-elevated border border-border-subtle transition-[opacity,background-color,border-color] duration-150 disabled:cursor-not-allowed disabled:opacity-50";

const HEADROOM_TONE = { ok: "text-text-secondary", over: "text-status-pending", full: "text-status-pending" } as const;

function OpenWebsiteTicketButton({ selected, loading, disabled, label, onClick }: { selected: boolean; loading: boolean; disabled: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={selected} disabled={disabled} className={cn(websiteTicketButtonClass(selected), "inline-flex min-h-11 items-center justify-center gap-2")} onClick={onClick} data-glass={selected ? "gold-selected" : "gold"} data-testid="topup-open-website-ticket">
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Ticket className="h-4 w-4" />} {label}
    </button>
  );
}

function OpenDiscordTicketButton({ selected, label, onClick }: { selected: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={selected} className={cn(discordTicketButtonClass(selected), "inline-flex min-h-11 items-center justify-center gap-2")} onClick={onClick} data-testid="topup-open-discord-ticket">
      <MessageCircle className="h-4 w-4" /> {label}
    </button>
  );
}

/** Manual top-up: website ticket or a Discord ticket. Creating a request never adds money by itself. */
export function BankTopupCard({
  currency,
  minTopUp,
  recent,
  embedded = false,
  presets = [],
  initialAmount,
  balance,
  maxWalletCap,
  lang = "en",
}: {
  currency: string;
  minTopUp: number;
  recent: RecentTopup[];
  /** Rendered inside a modal: no outer panel or heading (the modal supplies the title). */
  embedded?: boolean;
  /** Quick-pick amounts in whole major units. */
  presets?: number[];
  /** Pre-fills the amount (whole major units). */
  initialAmount?: number;
  /** Wallet balance in minor units. With `maxWalletCap` it turns on the live "you can add up to" line. */
  balance?: number;
  /** Effective wallet cap in minor units (null/undefined = unlimited: no line). */
  maxWalletCap?: number | null;
  /** Card language (storefront top-up modal). Dashboard callers leave it English. */
  lang?: Lang;
}) {
  const ar = lang === "ar";
  const tr = (key: string, vars?: Record<string, string | number>) => translate(lang, key, vars);
  /** Numbers, codes and emails stay left-to-right inside Arabic text. */
  const ltr = (v: React.ReactNode) => (ar ? <bdi dir="ltr">{v}</bdi> : v);
  /** Swaps `{token}` placeholders for isolated-LTR nodes in Arabic (plain text in English). */
  const withVars = (key: string, vars: Record<string, string>) => {
    if (!ar) return tr(key, vars);
    return translate(lang, key).split(/(\{\w+\})/).map((part, i) => {
      const name = /^\{(\w+)\}$/.exec(part)?.[1];
      return name && name in vars ? <bdi key={i} dir="ltr">{vars[name]}</bdi> : part;
    });
  };
  const money = (minor: number | null) => (minor === null ? tr("topup.toBeAgreed") : formatMoney(minor, currency));
  const statusLabel = (st: RecentTopup["status"]) => tr(st === "PENDING" ? "topup.pending" : st === "APPROVED" ? "topup.approved" : "topup.rejected");

  const { run, pending } = useAction();
  const [method, setMethod] = useState<TopupMethodKey>("BANK_TRANSFER");
  const [amount, setAmount] = useState(initialAmount !== undefined && initialAmount > 0 ? String(initialAmount) : "");
  const [ask, setAsk] = useState(false);
  const [created, setCreated] = useState<CreatedTopupRequest | null>(null);
  const [copied, setCopied] = useState(false);
  const [destination, setDestination] = useState<"website" | "discord" | null>(null);
  const [website, setWebsite] = useState<TopupWebsiteTicket | null>(null);

  async function openWebsiteTicket() {
    if (!created) return;
    setDestination("website");
    const r = await run(() => openTopupWebsiteTicketAction(created.code), { refresh: true });
    if (r.ok && r.data) setWebsite(r.data);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const r = await run(() => createTopupRequestAction({ method, amountMajor: ask ? undefined : amount, askInTicket: ask }), { refresh: true });
    if (r.ok && r.data) {
      setCreated(r.data);
      // Website ticket: the ticket was opened in the same step, so show it straight away; null falls back to the button.
      setDestination(r.data.method === "DISCORD_TICKET" ? "discord" : r.data.ticket ? "website" : null);
      setWebsite(r.data.method === "BANK_TRANSFER" ? r.data.ticket : null);
    }
  }

  async function copyMessage() {
    if (!created) return;
    const text = discordTicketMessage({ code: created.code, email: created.email, amountMinor: created.amount, method: created.method, currency });
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = Object.assign(document.createElement("textarea"), { value: text });
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const activeMethod = created?.method ?? method;
  const [introBefore, introAfter = ""] = tr("topup.intro.bank").split("{code}");
  const intro = activeMethod === "BANK_TRANSFER" && created && website
    ? tr("topup.intro.bankOpen")
    : activeMethod === "BANK_TRANSFER"
    ? <>{introBefore}<span className="num">{ltr(created ? created.code : "DP-XXXX")}</span>{introAfter}</>
    : tr("topup.intro.discord");

  // Live wallet-cap headroom (derived, no state): only when both the balance and a numeric cap are known.
  const headroom = typeof balance === "number" && typeof maxWalletCap === "number" ? walletHeadroom(balance, maxWalletCap) : null;
  const hState = headroom === null ? null : headroomState(headroom, ask ? null : amountInputToMinor(amount));
  const describedBy = hState ? "topup-headroom topup-hint" : "topup-hint";
  const Wrapper = embedded ? "div" : "section";
  return (
    <Wrapper className={embedded ? "space-y-4" : "glass-surface card-pad space-y-4"} data-testid="bank-topup" {...(ar ? { dir: "rtl", lang: "ar" } : {})} {...(embedded ? {} : { "aria-labelledby": "bank-topup-title" })}>
      {embedded ? (
        <p className="text-sm text-text-secondary">{intro}</p>
      ) : (
        <div>
          <h2 id="bank-topup-title" className="flex items-center gap-2 font-medium tracking-tight text-text-primary"><Landmark className="h-4 w-4 text-text-secondary" /> {tr(`topup.method.${activeMethod}`)}</h2>
          <p className="mt-1 text-sm text-text-secondary">{tr("topup.prefer")} {intro}</p>
        </div>
      )}

      {created ? (
        <div className="space-y-4" data-testid="topup-confirmation" role="status">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="eyebrow">{tr("topup.orderCode")}</div>
              <div className="num text-3xl font-semibold tracking-wider text-text-primary" data-testid="topup-code">{ltr(created.code)}</div>
            </div>
            <span className={cn("badge border", STATUS_STYLE.PENDING)}>{tr("topup.pending")}</span>
          </div>
          <dl className="divide-y divide-border-subtle border-y border-border-subtle text-sm">
            <div className="flex items-baseline justify-between gap-4 py-2"><dt className="text-text-secondary">{tr("topup.email")}</dt><dd className="min-w-0 break-all text-end text-text-primary" data-testid="topup-email">{ltr(created.email)}</dd></div>
            <div className="flex items-baseline justify-between gap-4 py-2"><dt className="text-text-secondary">{tr("topup.amount")}</dt><dd className="num text-end text-text-primary" data-testid="topup-amount">{created.amount === null ? money(null) : ltr(money(created.amount))}</dd></div>
            <div className="flex items-baseline justify-between gap-4 py-2"><dt className="text-text-secondary">{tr("topup.method")}</dt><dd className="text-end text-text-primary">{tr(`topup.method.${created.method}`)}</dd></div>
          </dl>
          {created.method === "BANK_TRANSFER" ? (
            <>
              {!website && (
                <div role="group" aria-label={tr("topup.openYourTicket")} className="grid gap-2" data-testid="topup-destination">
                  <OpenWebsiteTicketButton selected={destination === "website"} loading={pending && destination === "website"} disabled={pending} label={tr("topup.openWebsite")} onClick={() => void openWebsiteTicket()} />
                </div>
              )}
              {destination === "website" && website && (
                <div className="space-y-3 text-sm" data-testid="topup-website-ticket" role="status">
                  <p className="text-text-primary">{website.existing ? tr("topup.ticketExisting") : tr("topup.ticketOpen")} {tr("topup.ticketContains")}</p>
                  <a className={cn("inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium", GOLD_GLASS_CLASS)} data-glass="gold" href={website.url} data-testid="topup-website-ticket-link"><Ticket className="h-4 w-4" /> {withVars("topup.viewTicket", { id: String(website.ticketId) })}</a>
                </div>
              )}
            </>
          ) : (
            <div className="space-y-2" data-testid="topup-destination">
              <OpenDiscordTicketButton selected={destination === "discord"} label={tr("topup.openDiscord")} onClick={() => setDestination("discord")} />
              <div className="grid gap-2" data-testid="topup-discord-ticket">
                <button type="button" className={cn(copyDiscordMessageButtonClass, "inline-flex min-h-11 items-center justify-center gap-2")} onClick={() => void copyMessage()} data-testid="topup-copy">
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied ? tr("topup.copied") : tr("topup.copyMessage")}
                </button>
                <a className="btn-ghost min-h-11" href={created.discordUrl ?? "/dashboard/support"} target={created.discordUrl ? "_blank" : undefined} rel={created.discordUrl ? "noopener noreferrer" : undefined} data-testid="topup-ticket-link">
                  {created.discordUrl ? <ExternalLink className="h-4 w-4" /> : <MessageCircle className="h-4 w-4" />} {created.discordUrl ? tr("topup.joinDiscord") : tr("topup.openSupport")}
                </a>
              </div>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn min-h-11 text-text-secondary hover:bg-bg-elevated hover:text-text-primary" onClick={() => { setCreated(null); setAmount(""); setDestination(null); setWebsite(null); }}>{tr("topup.newRequest")}</button>
          </div>
          {created.method === "DISCORD_TICKET" ? (
            <p className="text-xs leading-relaxed text-text-secondary" data-testid="topup-verification-note">{tr("topup.discordNote")} {tr("topup.nothingAdded")}</p>
          ) : (
            <p className="text-xs leading-relaxed text-text-secondary">{tr("topup.nothingAdded")}</p>
          )}
        </div>
      ) : (
        <form onSubmit={(e) => void submit(e)} className="space-y-3" data-testid="topup-form">
          <div className="inline-flex rounded-lg border border-border-subtle bg-bg-inset p-1" role="group" aria-label={tr("topup.method")}>
            {TOPUP_METHODS.map((m) => (
              <button key={m} type="button" aria-pressed={method === m} onClick={() => setMethod(m)} data-testid={`topup-method-${m}`} className={cn("min-h-10 coarse:min-h-11 rounded-md px-3 text-sm font-medium transition-colors duration-150", method === m ? "bg-accent-muted text-text-primary" : "text-text-secondary hover:text-text-primary")}>
                {tr(`topup.method.${m}`)}
              </button>
            ))}
          </div>
          {presets.length > 0 && (
            <div className="flex flex-wrap gap-2" role="group" aria-label={tr("topup.quick")} data-testid="topup-presets">
              {presets.map((p) => (
                <button key={p} type="button" aria-pressed={!ask && Number(amount) === p} onClick={() => { setAsk(false); setAmount(String(p)); }} data-testid={`topup-preset-${p}`} className={cn("num min-h-11 rounded-lg border px-4 py-2 text-sm font-medium transition-colors duration-150", TOPUP_BUTTON_FOCUS_CLASS, !ask && Number(amount) === p ? "border-accent-primary bg-accent-muted text-text-primary" : "border-border-subtle text-text-secondary hover:bg-bg-elevated")}>
                  {ltr(`${p} ${currency}`)}
                </button>
              ))}
              <button type="button" aria-pressed={ask} onClick={() => setAsk(!ask)} data-testid="topup-preset-ask" className={cn("min-h-11 rounded-lg border px-4 py-2 text-sm font-medium transition-colors duration-150", TOPUP_BUTTON_FOCUS_CLASS, ask ? "border-accent-primary bg-accent-muted text-text-primary" : "border-border-subtle text-text-secondary hover:bg-bg-elevated")}>
                {tr("topup.ask")}
              </button>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
            <label className="block">
              <span className="label">{tr("topup.amountField", { currency })}</span>
              <input className={cn("input num", TOPUP_FOCUS_CLASS)} inputMode="decimal" value={amount} disabled={ask} onChange={(e) => setAmount(e.target.value)} placeholder={ask ? tr("topup.placeholderAsk") : tr("topup.placeholderMin", { amount: formatMoney(minTopUp, currency) })} data-testid="topup-amount-input" aria-describedby={describedBy} aria-invalid={hState === "over" ? true : undefined} />
            </label>
            {presets.length === 0 && (
              <label className="flex min-h-11 items-center gap-2 text-sm text-text-secondary">
                <input type="checkbox" className="h-4 w-4 accent-accent-primary" checked={ask} onChange={(e) => setAsk(e.target.checked)} data-testid="topup-ask" /> {tr("topup.ask")}
              </label>
            )}
          </div>
          {headroom !== null && hState && (
            <p id="topup-headroom" aria-live="polite" className={cn("text-xs leading-relaxed", HEADROOM_TONE[hState])} data-testid="topup-headroom">
              {withVars(`topup.headroom.${hState}`, { headroom: formatMoney(headroom, currency), cap: formatMoney(maxWalletCap as number, currency) })}
            </p>
          )}
          <p id="topup-hint" className="text-xs text-text-secondary">{tr(activeMethod === "BANK_TRANSFER" ? "topup.hint.bank" : "topup.hint.discord")}</p>
          <button className={cn("inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium sm:w-auto", GOLD_GLASS_CLASS)} data-glass="gold" disabled={pending || (!ask && !amount.trim())} data-testid="topup-submit">
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Landmark className="h-4 w-4" />} {tr("topup.submit")}
          </button>
        </form>
      )}

      {recent.length > 0 && (
        <div className="border-t border-border-subtle pt-3" data-testid="topup-recent">
          <div className="eyebrow mb-2">{tr("topup.recent")}</div>
          <ul className="space-y-1.5 text-sm">
            {recent.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="num font-medium text-text-primary">{ltr(r.code)}</span>
                <span className="num text-text-secondary">{r.amount === null ? money(null) : ltr(money(r.amount))}</span>
                <span className="text-xs text-text-secondary">{tr(r.method === "BANK_TRANSFER" && r.ticketId != null ? "topup.row.bankTicket" : `topup.method.${r.method}`)} · <TimeAgo date={r.createdAt} /></span>
                {r.ticketId != null && (
                  <a className="inline-flex items-center gap-1 text-xs text-text-primary underline-offset-2 hover:text-text-primary hover:underline" href={supportTicketUrl(r.ticketId)} data-testid="topup-recent-ticket-link"><Ticket className="h-3 w-3" /> {withVars("topup.viewTicket", { id: String(r.ticketId) })}</a>
                )}
                <span className={cn("badge ms-auto border", STATUS_STYLE[r.status])}>{statusLabel(r.status)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Wrapper>
  );
}
