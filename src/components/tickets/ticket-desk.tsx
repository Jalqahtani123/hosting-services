"use client";

import { TimeAgo } from "@/components/time-ago";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Archive, CheckCircle2, Coins, Flame, MessageSquarePlus, Send, Shield } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { EmptyState, Modal } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/ui/status";
import { approveTopUp, closeOwnTicket, createTicket, replyTicket, setTicketPriority, setTicketStatus } from "@/actions/tickets";
import { archiveWorldForTicket } from "@/actions/lifecycle";
import { Countdown } from "@/components/panel/grace-banner";
import { formatMoney, toMajor } from "@/lib/money";
import { cn, dateTime } from "@/lib/utils";

export type DeskTicket = {
  id: number;
  subject: string;
  category: string;
  priority: "NORMAL" | "HIGH" | "URGENT";
  status: string;
  serverId: string | null;
  serverStatus: string | null;
  graceEndsAt: string | null;
  attachments: { id: string; filename: string; mime: string; size: number }[];
  topUpAmount: number | null;
  topUpCreditedAt: string | null;
  updatedAt: string;
  user: { id: string; name: string | null; email: string; discordUsername: string | null; walletBalance: number | null };
  serverName: string | null;
};

export type DeskMessage = { id: string; body: string; isStaff: boolean; createdAt: string; author: string };

export function TicketDesk({
  mode,
  tickets,
  selected,
  messages,
  currency,
  isAdmin,
  canReply = true,
  canArchive = true,
  basePath,
  servers = [],
  filter,
}: {
  mode: "user" | "staff";
  tickets: DeskTicket[];
  selected: DeskTicket | null;
  messages: DeskMessage[];
  currency: string;
  isAdmin?: boolean;
  /** Staff without canReplyTickets get a read-only thread */
  canReply?: boolean;
  /** Staff without canManageGraceHolds cannot archive worlds */
  canArchive?: boolean;
  basePath: string;
  servers?: { id: string; name: string }[];
  filter?: string;
}) {
  const router = useRouter();
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const [reply, setReply] = useState("");
  const [newOpen, setNewOpen] = useState(false);
  const [draft, setDraft] = useState({ subject: "", category: "SUPPORT", body: "", serverId: "" });
  const [credit, setCredit] = useState("");
  const [creditNote, setCreditNote] = useState("");
  const thread = useRef<HTMLDivElement>(null);

  useEffect(() => {
    thread.current?.scrollTo({ top: thread.current.scrollHeight });
    if (selected?.topUpAmount) setCredit(String(toMajor(selected.topUpAmount)));
    setCreditNote(selected ? `Top-up via ticket #${selected.id}` : "");
  }, [selected, messages.length]);

  // live refresh of the open thread
  useEffect(() => {
    const t = setInterval(() => router.refresh(), 15_000);
    return () => clearInterval(t);
  }, [router]);

  const filters = ["ALL", "OPEN", "PENDING", "URGENT", "TOPUP", "HOLDS", "RESOLVED", "CLOSED"];

  return (
    <div className="grid h-[calc(100vh-10rem)] min-h-[32rem] gap-4 lg:grid-cols-[340px_1fr]">
      <div className="card flex min-h-0 flex-col">
        <div className="flex items-center justify-between border-b border-white/10 p-3">
          <h2 className="font-bold text-white">{mode === "staff" ? "Support & Top-Up Desk" : "My tickets"}</h2>
          {mode === "staff" && (
            <div className="flex rounded-lg border border-white/10 text-xs" role="group" aria-label="View">
              <span className="rounded-l-lg bg-brand/20 px-2 py-1 text-brand" data-testid="view-list" aria-current="true">List</span>
              <Link href={`${basePath}?view=board`} className="rounded-r-lg px-2 py-1 text-zinc-400 hover:bg-white/10" data-testid="view-board">Board</Link>
            </div>
          )}
          {mode === "user" && (
            <button className="btn-primary btn-sm" onClick={() => setNewOpen(true)}><MessageSquarePlus className="h-3.5 w-3.5" /> New</button>
          )}
        </div>
        {mode === "staff" && (
          <div className="flex flex-wrap gap-1 border-b border-white/5 p-2">
            {filters.map((f) => (
              <Link key={f} href={`${basePath}?filter=${f}`} className={cn("rounded-md px-2 py-0.5 text-xs", (filter ?? "OPEN") === f ? "bg-brand/20 text-brand" : "text-zinc-400 hover:bg-white/10")}>{f}</Link>
            ))}
          </div>
        )}
        <ul className="min-h-0 flex-1 divide-y divide-white/5 overflow-y-auto scrollbar-thin">
          {tickets.map((t) => (
            <li key={t.id}>
              <Link href={`${basePath}?ticket=${t.id}${filter ? `&filter=${filter}` : ""}`} className={cn("block px-3 py-3 hover:bg-white/5", selected?.id === t.id && "bg-brand/10")}>
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1.5 truncate text-sm font-semibold text-white">
                    {t.priority === "URGENT" && <Flame className="h-3.5 w-3.5 shrink-0 text-red-400" aria-label="Urgent" />}
                    {t.priority === "HIGH" && <Flame className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-label="High priority" />}
                    <span className="truncate">#{t.id} {t.subject}</span>
                  </span>
                  <StatusBadge status={t.status} />
                </div>
                <div className="mt-1 flex items-center gap-2 text-xs text-zinc-500">
                  {t.category === "TOPUP" && <span className="badge bg-amber-500/15 text-amber-300"><Coins className="h-3 w-3" />{t.topUpAmount ? formatMoney(t.topUpAmount, currency) : "Top-up"}</span>}
                  {t.category === "WORLD_BACKUP" && <span className="badge bg-red-500/15 text-red-300"><Archive className="h-3 w-3" />World hold</span>}
                  {mode === "staff" && <span className="truncate">{t.user.name ?? t.user.email}</span>}
                  <span className="ml-auto shrink-0"><TimeAgo date={t.updatedAt} /></span>
                </div>
              </Link>
            </li>
          ))}
          {tickets.length === 0 && <li className="p-6 text-center text-sm text-zinc-500">No tickets here.</li>}
        </ul>
      </div>

      <div className="card flex min-h-0 flex-col">
        {!selected ? (
          <div className="flex flex-1 items-center justify-center p-6">
            <EmptyState title="Select a ticket">{mode === "user" ? "Or open a new one — top-up requests are handled here too." : "Pick a ticket from the list to reply."}</EmptyState>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 p-4">
              <div className="min-w-0">
                <h3 className="truncate text-lg font-bold text-white">#{selected.id} · {selected.subject}</h3>
                <div className="text-xs text-zinc-400">
                  {selected.category}{selected.serverName ? ` · ${selected.serverName}` : ""}
                  {mode === "staff" && ` · ${selected.user.email}${selected.user.discordUsername ? ` · Discord: ${selected.user.discordUsername}` : ""} · wallet ${selected.user.walletBalance === null ? "Hidden by Admin" : formatMoney(selected.user.walletBalance, currency)}`}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge status={selected.status} />
                {mode === "staff" ? (
                  canReply && <>
                    <select className="input !w-auto !py-1 text-xs" value={selected.priority} onChange={(e) => run(() => setTicketPriority(selected.id, e.target.value as "NORMAL"))} aria-label="Priority">
                      {["NORMAL", "HIGH", "URGENT"].map((s) => <option key={s}>{s}</option>)}
                    </select>
                    <select className="input !w-auto !py-1 text-xs" value={selected.status} onChange={(e) => run(() => setTicketStatus(selected.id, e.target.value as "OPEN"))} aria-label="Status">
                      {["OPEN", "PENDING", "RESOLVED", "CLOSED"].map((s) => <option key={s}>{s}</option>)}
                    </select>
                  </>
                ) : (
                  selected.status !== "CLOSED" && <button className="btn-ghost btn-sm" onClick={() => run(() => closeOwnTicket(selected.id))}>Close ticket</button>
                )}
              </div>
            </div>
            {mode === "staff" && selected.category === "WORLD_BACKUP" && (
              <div className="flex flex-wrap items-center gap-3 border-b border-white/10 bg-red-500/5 p-4 text-sm">
                <Archive className="h-5 w-5 text-red-300" />
                <div className="min-w-0 flex-1 text-zinc-300">
                  {selected.serverStatus === "TERMINATED" ? (
                    "The server has already been deleted — the automatic archive (if any) is mentioned in the thread below."
                  ) : selected.graceEndsAt ? (
                    <>Server deletes in <Countdown to={selected.graceEndsAt} className="font-mono font-bold text-red-200" />. Archive the world now so you can send it later — the archive is also made automatically at deletion while this ticket is open.</>
                  ) : (
                    "Archive the customer's world folder now so you can send it to them later."
                  )}
                </div>
                {canArchive && selected.serverStatus !== "TERMINATED" && selected.serverId && (
                  <button className="btn-primary btn-sm" disabled={pending} onClick={() => run(() => archiveWorldForTicket(selected.id))}>
                    <Archive className="h-3.5 w-3.5" /> Archive world now
                  </button>
                )}
              </div>
            )}
            {mode === "staff" && selected.category === "TOPUP" && isAdmin && (
              <div className="border-b border-white/10 bg-amber-500/5 p-4">
                {selected.topUpCreditedAt ? (
                  <p className="flex items-center gap-2 text-sm text-emerald-300"><CheckCircle2 className="h-4 w-4" /> Credited on {dateTime(selected.topUpCreditedAt)}</p>
                ) : (
                  <form
                    className="flex flex-wrap items-end gap-2"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (await confirm({ title: `Credit ${credit} ${currency}?`, body: `Adds the amount to ${selected.user.email}'s wallet and closes the ticket. This cannot be undone.`, confirmLabel: "Approve top-up", danger: false })) void run(() => approveTopUp(selected.id, Number(credit), creditNote));
                    }}
                  >
                    <label className="block"><span className="label">Amount received ({currency})</span><input className="input w-36" type="number" step="0.01" min="0.01" value={credit} onChange={(e) => setCredit(e.target.value)} required /></label>
                    <label className="block flex-1"><span className="label">Ledger note</span><input className="input" value={creditNote} onChange={(e) => setCreditNote(e.target.value)} /></label>
                    <button className="btn-primary" disabled={pending || !(Number(credit) > 0)}>
                      <Coins className="h-4 w-4" /> Approve & Credit {Number(credit) > 0 ? formatMoney(Math.round(Number(credit) * 100), currency) : ""}
                    </button>
                  </form>
                )}
              </div>
            )}
            {selected.attachments.length > 0 && (
              <div className="flex flex-wrap gap-3 border-b border-white/10 p-4" aria-label="Attached receipts">
                {selected.attachments.map((a) => (
                  <a key={a.id} href={`/api/tickets/attachments/${a.id}`} target="_blank" rel="noreferrer" className="group block w-40 overflow-hidden rounded-xl border border-white/10 bg-black/30" title="Open full size">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/api/tickets/attachments/${a.id}`} alt={`Receipt ${a.filename}`} className="h-28 w-full object-cover transition group-hover:opacity-90" loading="lazy" />
                    <div className="truncate px-2 py-1 text-[11px] text-zinc-400">🧾 {a.filename}</div>
                  </a>
                ))}
              </div>
            )}
            <div ref={thread} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 scrollbar-thin">
              {messages.map((m) => (
                <div key={m.id} className={cn("flex", m.isStaff === (mode === "staff") ? "justify-end" : "justify-start")}>
                  <div className={cn("max-w-[80%] rounded-2xl px-4 py-2.5 text-sm", m.isStaff ? "bg-accent/20 text-zinc-100" : "bg-white/10 text-zinc-100")}>
                    <div className="mb-1 flex items-center gap-1.5 text-xs text-zinc-400">
                      {m.isStaff && <Shield className="h-3 w-3 text-accent" />}
                      {m.author} · {dateTime(m.createdAt)}
                    </div>
                    <div className="whitespace-pre-wrap">{m.body}</div>
                  </div>
                </div>
              ))}
            </div>
            {(mode === "staff" ? canReply : selected.status !== "CLOSED") && (
              <form
                className="flex gap-2 border-t border-white/10 p-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const r = await run(() => replyTicket(selected.id, reply), { silent: true });
                  if (r.ok) setReply("");
                }}
              >
                <textarea
                  className="input min-h-11 resize-none"
                  rows={2}
                  value={reply}
                  onChange={(e) => setReply(e.target.value)}
                  placeholder="Write a reply…"
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) e.currentTarget.form?.requestSubmit();
                  }}
                />
                <button className="btn-primary" disabled={pending || !reply.trim()}><Send className="h-4 w-4" /></button>
              </form>
            )}
          </>
        )}
      </div>

      <Modal open={newOpen} onClose={() => setNewOpen(false)} title="Open a support ticket">
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const r = await run(() => createTicket({ subject: draft.subject, category: draft.category as "SUPPORT", body: draft.body, serverId: draft.serverId || null }));
            if (r.ok && r.data) {
              setNewOpen(false);
              setDraft({ subject: "", category: "SUPPORT", body: "", serverId: "" });
              router.push(`${basePath}?ticket=${r.data.id}`);
            }
          }}
        >
          <label className="block"><span className="label">Subject</span><input className="input" value={draft.subject} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} required minLength={3} /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="label">Category</span>
              <select className="input" value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })}>
                <option value="SUPPORT">General support</option>
                <option value="TECHNICAL">Technical issue</option>
                <option value="BILLING">Billing</option>
              </select>
            </label>
            <label className="block">
              <span className="label">Server</span>
              <select className="input" value={draft.serverId} onChange={(e) => setDraft({ ...draft, serverId: e.target.value })}>
                <option value="">— none —</option>
                {servers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
          </div>
          <label className="block"><span className="label">Message</span><textarea className="input min-h-32" value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} required minLength={3} /></label>
          <p className="text-xs text-zinc-500">Need to add funds? Use <span className="text-brand">Add Funds / Top Up</span> on the Wallet page — it opens a top-up ticket with the payment instructions.</p>
          <button className="btn-primary w-full" disabled={pending}>Open ticket</button>
        </form>
      </Modal>
    </div>
  );
}
