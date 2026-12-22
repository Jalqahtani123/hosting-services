"use client";

import { useState } from "react";
import { Check, Copy, ExternalLink, Landmark, Loader2, MessageCircle, Ticket } from "lucide-react";
import { createTopupRequestAction, openTopupWebsiteTicketAction, type CreatedTopupRequest, type TopupWebsiteTicket } from "@/actions/topup-requests";
import { useAction } from "@/components/ui/use-action";
import { TimeAgo } from "@/components/time-ago";
import { amountLabel, DISCORD_VERIFICATION_NOTE, discordTicketMessage, supportTicketUrl, TOPUP_METHODS, TOPUP_METHOD_LABEL, topupRowLabel, type TopupMethodKey } from "@/lib/topup-request";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

export type RecentTopup = { id: string; code: string; amount: number | null; method: TopupMethodKey; status: "PENDING" | "APPROVED" | "REJECTED"; createdAt: string; /** BILLING website ticket already opened for this request, if any */ ticketId?: number | null };

const STATUS_STYLE = {
  PENDING: "border-amber-500/25 bg-amber-500/10 text-amber-300",
  APPROVED: "border-emerald-500/25 bg-emerald-500/10 text-emerald-300",
  REJECTED: "border-red-500/25 bg-red-500/10 text-red-300",
} as const;

/** Translucent purple liquid glass: never an opaque fill. Unlayered fallbacks in globals.css ([data-glass="purple"]) keep it solid for reduced transparency. */
export const PURPLE_GLASS_CLASS = "bg-[#7c3aed]/70 hover:bg-[#6d28d9]/85 text-[#f5f5f7] backdrop-blur-md border border-violet-300/25 shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] transition-[opacity,background-color,border-color] duration-150 disabled:cursor-not-allowed disabled:opacity-50";

/** Soft violet focus for the top-up card only. Important (`!`) because the global :focus-visible outline is unlayered and `.input` sets a white ring/border; the outline keeps a visible indicator for keyboard users. */
export const TOPUP_BUTTON_FOCUS_CLASS = "focus-visible:ring-2 focus-visible:ring-violet-400/40 focus-visible:outline-violet-300/60!";
export const TOPUP_FOCUS_CLASS = "focus:border-violet-300/50! focus:ring-2 focus:ring-violet-400/30! focus-visible:outline-violet-300/60!";

const websiteTicketButtonClass = (selected: boolean) => selected
  ? "w-full rounded-xl px-4 py-2.5 text-sm font-medium bg-[#8b5cf6]/20 text-[#ede9fe] border border-[#a78bfa]/45 shadow-[inset_0_1px_0_rgba(196,181,253,0.30),0_8px_24px_rgba(76,29,149,0.28)] backdrop-blur-md transition-[opacity,background-color,border-color] duration-150 disabled:cursor-not-allowed disabled:opacity-50"
  : cn("w-full rounded-xl px-4 py-2.5 text-sm font-medium", PURPLE_GLASS_CLASS);
const discordTicketButtonClass = (selected: boolean) => selected
  ? "w-full rounded-xl px-4 py-2.5 text-sm font-medium bg-[#8b5cf6]/16 text-[#ede9fe] border border-[#a78bfa]/40 transition-[opacity,background-color,border-color] duration-150 disabled:cursor-not-allowed disabled:opacity-50"
  : "w-full rounded-xl px-4 py-2.5 text-sm font-medium bg-white/[0.05] text-white/80 hover:bg-white/[0.09] border border-white/[0.12] transition-[opacity,background-color,border-color] duration-150 disabled:cursor-not-allowed disabled:opacity-50";
const copyDiscordMessageButtonClass = "w-full rounded-xl px-3 py-2 text-xs font-medium text-white/70 hover:text-white bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.08] transition-[opacity,background-color,border-color] duration-150 disabled:cursor-not-allowed disabled:opacity-50";

function OpenWebsiteTicketButton({ selected, loading, disabled, onClick }: { selected: boolean; loading: boolean; disabled: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={selected} disabled={disabled} className={cn(websiteTicketButtonClass(selected), "inline-flex min-h-11 items-center justify-center gap-2")} onClick={onClick} data-glass={selected ? "purple-selected" : "purple"} data-testid="topup-open-website-ticket">
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Ticket className="h-4 w-4" />} Open Website Ticket
    </button>
  );
}

function OpenDiscordTicketButton({ selected, onClick }: { selected: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={selected} className={cn(discordTicketButtonClass(selected), "inline-flex min-h-11 items-center justify-center gap-2")} onClick={onClick} data-testid="topup-open-discord-ticket">
      <MessageCircle className="h-4 w-4" /> Open Discord Ticket
    </button>
  );
}

/** Manual top-up: bank transfer or a Discord ticket. Creating a request never adds money by itself. */
export function BankTopupCard({
  currency,
  minTopUp,
  recent,
  embedded = false,
  presets = [],
  initialAmount,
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
}) {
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
      // Bank transfer: the ticket was opened in the same step, so show it straight away; null falls back to the button.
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
  const intro = activeMethod === "BANK_TRANSFER" && created && website
    ? "Your request is sent and your ticket is open. Your wallet is credited only after we confirm your payment."
    : activeMethod === "BANK_TRANSFER"
    ? <>Send a request, then open a Website Ticket with your Order Code{created ? <> <span className="num">{created.code}</span></> : <> <span className="num">DP-XXXX</span></>}. Your wallet is credited only after we confirm your payment.</>
    : "Send a request, then quote your Order Code in a Discord ticket. Your wallet is credited only after we confirm your payment.";
  const Wrapper = embedded ? "div" : "section";
  return (
    <Wrapper className={embedded ? "space-y-4" : "glass-surface card-pad space-y-4"} data-testid="bank-topup" {...(embedded ? {} : { "aria-labelledby": "bank-topup-title" })}>
      {embedded ? (
        <p className="text-sm text-zinc-400">{intro}</p>
      ) : (
        <div>
          <h2 id="bank-topup-title" className="flex items-center gap-2 font-medium tracking-tight text-white"><Landmark className="h-4 w-4 text-white/50" /> {activeMethod === "BANK_TRANSFER" ? "Bank transfer" : "Discord ticket"}</h2>
          <p className="mt-1 text-sm text-zinc-400">Prefer to pay manually? {intro}</p>
        </div>
      )}

      {created ? (
        <div className="space-y-4" data-testid="topup-confirmation" role="status">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="eyebrow">Order Code</div>
              <div className="num text-3xl font-semibold tracking-wider text-white" data-testid="topup-code">{created.code}</div>
            </div>
            <span className={cn("badge border", STATUS_STYLE.PENDING)}>Pending</span>
          </div>
          <dl className="divide-y divide-white/[0.06] border-y border-white/[0.06] text-sm">
            <div className="flex items-baseline justify-between gap-4 py-2"><dt className="text-white/58">Email</dt><dd className="min-w-0 break-all text-end text-[#f5f5f7]" data-testid="topup-email">{created.email}</dd></div>
            <div className="flex items-baseline justify-between gap-4 py-2"><dt className="text-white/58">Amount</dt><dd className="num text-end text-[#f5f5f7]" data-testid="topup-amount">{amountLabel(created.amount, currency)}</dd></div>
            <div className="flex items-baseline justify-between gap-4 py-2"><dt className="text-white/58">Method</dt><dd className="text-end text-[#f5f5f7]">{TOPUP_METHOD_LABEL[created.method]}</dd></div>
          </dl>
          {created.method === "BANK_TRANSFER" ? (
            <>
              {!website && (
                <div role="group" aria-label="Open your ticket" className="grid gap-2" data-testid="topup-destination">
                  <OpenWebsiteTicketButton selected={destination === "website"} loading={pending && destination === "website"} disabled={pending} onClick={() => void openWebsiteTicket()} />
                </div>
              )}
              {destination === "website" && website && (
                <div className="space-y-3 text-sm" data-testid="topup-website-ticket" role="status">
                  <p className="text-zinc-200">{website.existing ? "Your ticket for this request is already open." : "Your ticket is open."} It already contains your Order Code, method and amount.</p>
                  <a className={cn("inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium", PURPLE_GLASS_CLASS)} data-glass="purple" href={website.url} data-testid="topup-website-ticket-link"><Ticket className="h-4 w-4" /> View ticket #{website.ticketId}</a>
                </div>
              )}
            </>
          ) : (
            <div className="space-y-2" data-testid="topup-destination">
              <OpenDiscordTicketButton selected={destination === "discord"} onClick={() => setDestination("discord")} />
              <div className="grid gap-2" data-testid="topup-discord-ticket">
                <button type="button" className={cn(copyDiscordMessageButtonClass, "inline-flex min-h-11 items-center justify-center gap-2")} onClick={() => void copyMessage()} data-testid="topup-copy">
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied ? "Copied" : "Copy message for Discord ticket"}
                </button>
                <a className="btn-ghost min-h-11" href={created.discordUrl ?? "/dashboard/support"} target={created.discordUrl ? "_blank" : undefined} rel={created.discordUrl ? "noopener noreferrer" : undefined} data-testid="topup-ticket-link">
                  {created.discordUrl ? <ExternalLink className="h-4 w-4" /> : <MessageCircle className="h-4 w-4" />} {created.discordUrl ? "Join Discord & open a ticket" : "Open a support ticket"}
                </a>
              </div>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn min-h-11 text-white/58 hover:bg-white/[0.06] hover:text-white" onClick={() => { setCreated(null); setAmount(""); setDestination(null); setWebsite(null); }}>New request</button>
          </div>
          {created.method === "DISCORD_TICKET" ? (
            <p className="text-xs leading-relaxed text-white/70" data-testid="topup-verification-note">{DISCORD_VERIFICATION_NOTE} Nothing has been added to your wallet yet.</p>
          ) : (
            <p className="text-xs leading-relaxed text-white/70">Nothing has been added to your wallet yet.</p>
          )}
        </div>
      ) : (
        <form onSubmit={(e) => void submit(e)} className="space-y-3" data-testid="topup-form">
          <div className="inline-flex rounded-lg border border-white/[0.08] sf:border-indigo-300/20 bg-black/30 p-1" role="group" aria-label="Method">
            {TOPUP_METHODS.map((m) => (
              <button key={m} type="button" aria-pressed={method === m} onClick={() => setMethod(m)} data-testid={`topup-method-${m}`} className={cn("min-h-10 rounded-md px-3 text-sm font-medium transition-colors duration-150", method === m ? "bg-white/[0.12] text-white sf:bg-indigo-400/[0.16] sf:text-indigo-50" : "text-white/58 hover:text-white sf:hover:text-indigo-100")}>
                {TOPUP_METHOD_LABEL[m]}
              </button>
            ))}
          </div>
          {presets.length > 0 && (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Quick amounts" data-testid="topup-presets">
              {presets.map((p) => (
                <button key={p} type="button" aria-pressed={!ask && Number(amount) === p} onClick={() => { setAsk(false); setAmount(String(p)); }} data-testid={`topup-preset-${p}`} className={cn("num min-h-11 rounded-lg border px-4 py-2 text-sm font-medium transition-colors duration-150", TOPUP_BUTTON_FOCUS_CLASS, !ask && Number(amount) === p ? "border-white/40 bg-white/[0.12] text-white sf:border-indigo-300/50 sf:bg-indigo-400/[0.16] sf:text-indigo-50" : "border-white/[0.10] text-white/70 hover:bg-white/[0.06]")}>
                  {p} {currency}
                </button>
              ))}
              <button type="button" aria-pressed={ask} onClick={() => setAsk(!ask)} data-testid="topup-preset-ask" className={cn("min-h-11 rounded-lg border px-4 py-2 text-sm font-medium transition-colors duration-150", TOPUP_BUTTON_FOCUS_CLASS, ask ? "border-white/40 bg-white/[0.12] text-white sf:border-indigo-300/50 sf:bg-indigo-400/[0.16] sf:text-indigo-50" : "border-white/[0.10] text-white/70 hover:bg-white/[0.06]")}>
                Ask in ticket
              </button>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
            <label className="block">
              <span className="label">Amount ({currency})</span>
              <input className={cn("input num", TOPUP_FOCUS_CLASS)} inputMode="decimal" value={amount} disabled={ask} onChange={(e) => setAmount(e.target.value)} placeholder={ask ? "We will agree it in the ticket" : `Minimum ${formatMoney(minTopUp, currency)}`} data-testid="topup-amount-input" aria-describedby="topup-hint" />
            </label>
            {presets.length === 0 && (
              <label className="flex min-h-11 items-center gap-2 text-sm text-zinc-300">
                <input type="checkbox" className="h-4 w-4 accent-zinc-200" checked={ask} onChange={(e) => setAsk(e.target.checked)} data-testid="topup-ask" /> Ask in ticket
              </label>
            )}
          </div>
          <p id="topup-hint" className="text-xs text-white/58">Not sure about the amount? Tap &ldquo;Ask in ticket&rdquo; and agree it with us {activeMethod === "BANK_TRANSFER" ? "in your Website Ticket" : "on Discord"}.</p>
          <button className={cn("inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium sm:w-auto", PURPLE_GLASS_CLASS)} data-glass="purple" disabled={pending || (!ask && !amount.trim())} data-testid="topup-submit">
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Landmark className="h-4 w-4" />} Request top-up
          </button>
        </form>
      )}

      {recent.length > 0 && (
        <div className="border-t border-white/[0.08] pt-3" data-testid="topup-recent">
          <div className="eyebrow mb-2">Your recent requests</div>
          <ul className="space-y-1.5 text-sm">
            {recent.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="num font-medium text-white">{r.code}</span>
                <span className="num text-zinc-300">{amountLabel(r.amount, currency)}</span>
                <span className="text-xs text-white/58">{topupRowLabel(r.method, r.ticketId != null)} · <TimeAgo date={r.createdAt} /></span>
                {r.ticketId != null && (
                  <a className="inline-flex items-center gap-1 text-xs text-zinc-200 underline-offset-2 hover:text-white hover:underline" href={supportTicketUrl(r.ticketId)} data-testid="topup-recent-ticket-link"><Ticket className="h-3 w-3" /> View ticket #{r.ticketId}</a>
                )}
                <span className={cn("badge ms-auto border", STATUS_STYLE[r.status])}>{r.status === "PENDING" ? "Pending" : r.status === "APPROVED" ? "Approved" : "Rejected"}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Wrapper>
  );
}
