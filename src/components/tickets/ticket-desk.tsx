"use client";

import { TimeAgo } from "@/components/time-ago";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useEffect, useRef, useState } from "react";
import { Archive, Flame, Loader2, MessageSquarePlus, RotateCcw, Send, Shield, X } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { EmptyState, Modal } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/ui/status";
import { closeOwnTicket, createTicket, replyTicket, setTicketPriority, setTicketStatus } from "@/actions/tickets";
import { archiveWorldForTicket } from "@/actions/lifecycle";
import { Countdown } from "@/components/panel/grace-banner";
import { formatMoney } from "@/lib/money";
import { cn, dateTime } from "@/lib/utils";
import { PAYMENT_PROOFS } from "@/lib/payment-proof";
import { ImagePicker, uploadTicketImages } from "./image-picker";
import { useToast } from "@/components/ui/toast";
import { useT } from "@/components/i18n-provider";
import { latestCreatedAt, mergeMessages, nextPollDelay, type PendingReply, type ThreadMessage } from "@/lib/ticket-thread";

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
  updatedAt: string;
  user: { id: string; name: string | null; email: string; discordUsername: string | null; walletBalance: number | null };
  serverName: string | null;
};

export type DeskMessage = ThreadMessage;

export function TicketDesk({
  mode,
  tickets,
  selected,
  messages,
  currency,
  canReply = true,
  canArchive = true,
  basePath,
  servers = [],
  filter,
  showClosed = false,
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
  /** Staff: closed tickets are listed too (the "Show archived / closed" toggle) */
  showClosed?: boolean;
}) {
  const router = useRouter();
  const { t, lang } = useT();
  const { run, pending } = useAction();
  const [reply, setReply] = useState("");
  const [replyFiles, setReplyFiles] = useState<File[]>([]);
  const [newFiles, setNewFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const toast = useToast();
  const [newOpen, setNewOpen] = useState(false);
  const [draft, setDraft] = useState({ subject: "", category: "SUPPORT", body: "", serverId: "" });
  const thread = useRef<HTMLDivElement>(null);

  // Replies confirmed or polled in since the page was rendered, and replies still on their way to the server.
  // Everything live is keyed by ticket id, so a late response for ticket A can never show up in ticket B's thread.
  const selectedId = selected?.id ?? null;
  const [extraState, setExtraState] = useState<{ id: number | null; list: DeskMessage[] }>({ id: null, list: [] });
  const [pendingAll, setPendingAll] = useState<(PendingReply & { ticketId: number; files: File[] })[]>([]);
  const [liveState, setLiveState] = useState<{ id: number; status: string } | null>(null);
  const extra = extraState.id === selectedId ? extraState.list : [];
  const pendingReplies = pendingAll.filter((p) => p.ticketId === selectedId);
  const liveStatus = liveState && liveState.id === selectedId ? liveState.status : null;
  const shown = mergeMessages(messages, extra);
  const lastSeen = useRef<string | null>(null);
  lastSeen.current = latestCreatedAt(shown);
  const addExtra = (ticketId: number, incoming: DeskMessage[]) =>
    setExtraState((cur) => {
      const base = cur.id === ticketId ? cur.list : [];
      const merged = mergeMessages(base, incoming);
      return cur.id === ticketId && merged === base ? cur : { id: ticketId, list: merged };
    });

  useEffect(() => {
    thread.current?.scrollTo({ top: thread.current.scrollHeight });
  }, [selectedId, shown.length, pendingReplies.length]);

  // Live thread: a tiny JSON poll for new messages only (3 s while the conversation is active, slower when idle, paused in a
  // background tab and resumed the moment it is visible again). No page reload, so nothing flickers or loses scroll / typing.
  useEffect(() => {
    if (selectedId === null) return;
    const ticketId: number = selectedId;
    // `stopped` + abort on cleanup: when the ticket changes, a response that is still in flight is discarded, never merged.
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let empty = 0;
    const ctl = new AbortController();
    const schedule = () => {
      if (!stopped) timer = setTimeout(tick, nextPollDelay(empty, document.visibilityState === "hidden"));
    };
    async function tick() {
      if (stopped) return;
      if (document.visibilityState === "hidden") return schedule();
      try {
        const q = lastSeen.current ? `?after=${encodeURIComponent(lastSeen.current)}` : "";
        const res = await fetch(`/api/tickets/${ticketId}/messages${q}`, { cache: "no-store", signal: ctl.signal });
        if (res.status === 401 || res.status === 404) return; // gone or signed out: stop polling
        if (res.ok) {
          const data = (await res.json()) as { messages: DeskMessage[]; status: string };
          if (!stopped) {
            setLiveState({ id: ticketId, status: data.status });
            addExtra(ticketId, data.messages);
            const fresh = data.messages.some((m) => !lastSeen.current || m.createdAt > lastSeen.current);
            empty = fresh ? 0 : empty + 1;
          }
        }
      } catch {
        /* offline or aborted: try again on the next tick */
      }
      schedule();
    }
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        clearTimeout(timer);
        empty = 0;
        void tick();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    schedule();
    return () => {
      stopped = true;
      clearTimeout(timer);
      ctl.abort();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [selectedId]);

  // The ticket list (status, "updated" time, other tickets) is synced with the page itself once a minute and after a send,
  // always in a transition so typing and scrolling stay smooth.
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") startTransition(() => router.refresh());
    }, 60_000);
    return () => clearInterval(t);
  }, [router]);

  /** Optimistic send: the bubble appears instantly as "Sending…", is swapped for the saved message, or turns into a Retry. */
  async function sendReply(ticketId: number, tempId: string, text: string, files: File[]) {
    setPendingAll((p) => p.map((x) => (x.tempId === tempId ? { ...x, state: "sending", error: undefined } : x)));
    let r: Awaited<ReturnType<typeof replyTicket>>;
    try {
      r = await replyTicket(ticketId, text);
    } catch {
      r = { ok: false, error: "Could not reach the server" };
    }
    if (!r.ok || !r.data) {
      const error = r.ok ? "Not sent" : r.error;
      setPendingAll((p) => p.map((x) => (x.tempId === tempId ? { ...x, state: "failed", error } : x)));
      return;
    }
    const saved = r.data;
    setPendingAll((p) => p.filter((x) => x.tempId !== tempId));
    addExtra(ticketId, [saved]);
    if (files.length) {
      // uploadTicketImages never throws: a failure comes back as text and is shown as a toast (the reply itself is already saved)
      const err = await uploadTicketImages(ticketId, files);
      if (err) toast("error", `Reply sent, but the images were not: ${err}`);
    }
    startTransition(() => router.refresh());
  }

  const filters = ["ALL", "OPEN", "PENDING", "URGENT", "HOLDS", "RESOLVED", ...(showClosed ? ["CLOSED"] : [])];
  const archivedQs = showClosed ? "&archived=1" : "";

  return (
    <div className="grid h-[calc(100vh-10rem)] min-h-[32rem] gap-4 lg:grid-cols-[340px_1fr]">
      <div className="card flex min-h-0 flex-col">
        <div className="flex items-center justify-between border-b border-border-subtle p-3">
          <h2 className="text-sm font-medium tracking-tight text-text-primary">{mode === "staff" ? t("dash.tk.all") : t("dash.tk.mine")}</h2>
          {mode === "staff" && (
            <div className="flex rounded-lg border border-border-subtle text-xs" role="group" aria-label={t("dash.tk.view")}>
              <span className="rounded-s-lg bg-text-primary/[0.07] px-2 py-1 text-text-primary coarse:inline-flex coarse:min-h-11 coarse:items-center" data-testid="view-list" aria-current="true">{t("dash.tk.list")}</span>
              <Link href={`${basePath}?view=board`} className="rounded-e-lg px-2 py-1 text-text-secondary hover:bg-text-primary/10 coarse:inline-flex coarse:min-h-11 coarse:items-center" data-testid="view-board">{t("dash.tk.board")}</Link>
            </div>
          )}
          {mode === "user" && (
            <button className="btn-primary btn-sm min-h-10" onClick={() => setNewOpen(true)} aria-label={t("dash.tk.newAria")}><MessageSquarePlus className="h-3.5 w-3.5" /> {t("dash.tk.new")}</button>
          )}
        </div>
        {mode === "staff" && (
          <div className="flex flex-wrap items-center gap-1 border-b border-border-subtle p-2">
            {filters.map((f) => (
              <Link key={f} href={`${basePath}?filter=${f}${archivedQs}`} className={cn("rounded-md px-2 py-0.5 text-xs coarse:inline-flex coarse:min-h-11 coarse:items-center", (filter ?? "OPEN") === f ? "bg-text-primary/[0.07] text-text-primary" : "text-text-secondary hover:bg-text-primary/10")}>{f}</Link>
            ))}
            <Link
              href={`${basePath}?filter=${showClosed && filter === "CLOSED" ? "OPEN" : filter ?? "OPEN"}${showClosed ? "" : "&archived=1"}`}
              className="ms-auto rounded-md px-2 py-0.5 text-xs coarse:inline-flex coarse:min-h-11 coarse:items-center text-text-muted hover:bg-text-primary/10 hover:text-text-secondary"
              data-testid="toggle-archived"
            >
              {showClosed ? "Hide archived / closed" : "Show archived / closed"}
            </Link>
          </div>
        )}
        <ul className="min-h-0 flex-1 divide-y divide-text-primary/[0.06] overflow-y-auto scrollbar-thin">
          {tickets.map((tk) => (
            <li key={tk.id}>
              <Link href={`${basePath}?ticket=${tk.id}${filter ? `&filter=${filter}` : ""}${archivedQs}`} className={cn("block px-3 py-3 hover:bg-text-primary/5", selected?.id === tk.id && "bg-text-primary/[0.07]")}>
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1.5 truncate text-sm font-medium text-text-primary">
                    {tk.priority === "URGENT" && <Flame className="h-3.5 w-3.5 shrink-0 text-status-offline" aria-label={t("dash.tk.urgent")} />}
                    {tk.priority === "HIGH" && <Flame className="h-3.5 w-3.5 shrink-0 text-status-pending" aria-label={t("dash.tk.high")} />}
                    <span className="truncate"><span className="num">#{tk.id}</span> {tk.subject}</span>
                  </span>
                  <StatusBadge status={tk.status} />
                </div>
                <div className="mt-1 flex items-center gap-2 text-xs tabular-nums text-text-secondary">
                  {tk.category === "WORLD_BACKUP" && <span className="badge bg-status-offline/15 text-status-offline"><Archive className="h-3 w-3" />{t("dash.tk.worldHold")}</span>}
                  {mode === "staff" && <span className="truncate">{tk.user.name ?? tk.user.email}</span>}
                  <span className="ms-auto shrink-0"><TimeAgo date={tk.updatedAt} /></span>
                </div>
              </Link>
            </li>
          ))}
          {tickets.length === 0 && mode === "staff" && <li className="p-6 text-center text-sm text-text-muted">{t("dash.tk.none")}</li>}
        </ul>
      </div>

      <div className="card flex min-h-0 flex-col">
        {!selected ? (
          <div className="flex flex-1 items-center justify-center p-6">
            {mode === "user" && tickets.length === 0 ? (
              <EmptyState testId="empty-support" title={t("dash.board.noTickets")} action={<button className="btn-primary min-h-11" onClick={() => setNewOpen(true)}><MessageSquarePlus className="h-4 w-4" /> {t("dash.tk.openOne")}</button>}>
                {t("dash.tk.emptyBody")}
              </EmptyState>
            ) : (
              <EmptyState title={t("dash.tk.select")}>{mode === "user" ? t("dash.tk.orNew") : t("dash.tk.pick")}</EmptyState>
            )}
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle p-4">
              <div className="min-w-0">
                <h3 className="truncate text-base font-medium tracking-tight text-text-primary"><span className="num">#{selected.id}</span> · {selected.subject}</h3>
                <div className="text-xs text-text-secondary">
                  {selected.category}{selected.serverName ? ` · ${selected.serverName}` : ""}
                  {mode === "staff" && ` · ${selected.user.email}${selected.user.discordUsername ? ` · Discord: ${selected.user.discordUsername}` : ""} · wallet ${selected.user.walletBalance === null ? "Hidden by Admin" : formatMoney(selected.user.walletBalance, currency)}`}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge status={liveStatus ?? selected.status} />
                {mode === "staff" ? (
                  canReply && <>
                    <select className="input !w-auto !py-1 text-xs" value={selected.priority} onChange={(e) => run(() => setTicketPriority(selected.id, e.target.value as "NORMAL"))} aria-label={t("dash.tk.priority")}>
                      {["NORMAL", "HIGH", "URGENT"].map((s) => <option key={s}>{s}</option>)}
                    </select>
                    <select className="input !w-auto !py-1 text-xs" value={selected.status} onChange={(e) => run(() => setTicketStatus(selected.id, e.target.value as "OPEN"))} aria-label={t("dash.tk.status")}>
                      {["OPEN", "PENDING", "RESOLVED", "CLOSED"].map((s) => <option key={s}>{s}</option>)}
                    </select>
                  </>
                ) : (
                  selected.status !== "CLOSED" && <button className="btn-ghost btn-sm" onClick={() => run(() => closeOwnTicket(selected.id))}>{t("dash.tk.close")}</button>
                )}
              </div>
            </div>
            {mode === "staff" && selected.category === "WORLD_BACKUP" && (
              <div className="flex flex-wrap items-center gap-3 border-b border-border-subtle bg-status-offline/5 p-4 text-sm">
                <Archive className="h-5 w-5 text-status-offline" />
                <div className="min-w-0 flex-1 text-text-secondary">
                  {selected.serverStatus === "TERMINATED" ? (
                    "The server has already been deleted, the automatic archive (if any) is mentioned in the thread below."
                  ) : selected.graceEndsAt ? (
                    <>Server deletes in <Countdown to={selected.graceEndsAt} className="num font-semibold text-status-offline" />. Archive the world now so you can send it later, the archive is also made automatically at deletion while this ticket is open.</>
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
            {selected.attachments.length > 0 && (
              <div className="flex flex-wrap gap-3 border-b border-border-subtle p-4" aria-label="Attached receipts">
                {selected.attachments.map((a) => (
                  <a key={a.id} href={`/api/tickets/attachments/${a.id}`} target="_blank" rel="noreferrer" className="group block w-40 overflow-hidden rounded-xl border border-border-subtle bg-bg-canvas/30" title="Open full size">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/api/tickets/attachments/${a.id}`} alt={`Receipt ${a.filename}`} className="h-28 w-full object-cover transition group-hover:opacity-90" loading="lazy" />
                    <div className="truncate px-2 py-1 text-[11px] text-text-secondary">🧾 {a.filename}</div>
                  </a>
                ))}
              </div>
            )}
            <div ref={thread} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 scrollbar-thin">
              {shown.map((m) => (
                <div key={m.id} className={cn("flex", m.isStaff === (mode === "staff") ? "justify-end" : "justify-start")}>
                  <div className={cn("max-w-[80%] rounded-xl px-4 py-2.5 text-sm", m.isStaff ? "bg-text-primary/[0.10] text-text-primary" : "bg-text-primary/[0.05] text-text-primary")}>
                    <div className="mb-1 flex items-center gap-1.5 text-xs text-text-secondary">
                      {m.isStaff && <Shield className="h-3 w-3 text-text-secondary" />}
                      {m.author} · {dateTime(m.createdAt)}
                    </div>
                    <div className="whitespace-pre-wrap">{m.body}</div>
                  </div>
                </div>
              ))}
              {pendingReplies.map((p) => (
                <div key={p.tempId} className="flex justify-end" data-testid="pending-reply" data-state={p.state}>
                  <div className={cn("max-w-[80%] rounded-xl px-4 py-2.5 text-sm", p.state === "failed" ? "border border-status-offline/40 bg-status-offline/10 text-text-primary" : "bg-text-primary/[0.10] text-text-primary opacity-70")}>
                    <div className="whitespace-pre-wrap">{p.body}</div>
                    <div className="mt-1.5 flex items-center gap-2 text-xs">
                      {p.state === "sending" ? (
                        <span className="inline-flex items-center gap-1 text-text-secondary"><Loader2 className="h-3 w-3 animate-spin motion-reduce:animate-none" /> Sending…</span>
                      ) : (
                        <>
                          <span className="text-status-offline">{p.error ?? "Not sent"}</span>
                          <button type="button" className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-semibold text-text-primary hover:bg-text-primary/10" onClick={() => void sendReply(p.ticketId, p.tempId, p.body, p.files)} data-testid="retry-reply"><RotateCcw className="h-3 w-3" /> Retry</button>
                          <button type="button" className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-text-secondary hover:bg-text-primary/10" onClick={() => setPendingAll((x) => x.filter((y) => y.tempId !== p.tempId))} aria-label="Discard unsent reply"><X className="h-3 w-3" /></button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
            {(mode === "staff" ? canReply : selected.status !== "CLOSED") && (
              <form
                className="space-y-2 border-t border-border-subtle p-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  const text = reply.trim() || (replyFiles.length ? "Attached screenshot(s)." : "");
                  if (!text) return;
                  const files = replyFiles;
                  // clear the box at once and show the bubble; the server round-trip happens in the background
                  setReply("");
                  setReplyFiles([]);
                  const tempId = `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
                  setPendingAll((p) => [...p, { ticketId: selected.id, tempId, body: text, state: "sending", files }]);
                  void sendReply(selected.id, tempId, text, files);
                }}
              >
                <div className="flex gap-2">
                  <textarea
                    className="input min-h-11 resize-none"
                    rows={2}
                    value={reply}
                    onChange={(e) => setReply(e.target.value)}
                    placeholder={t("dash.tk.replyPh")}
                    aria-label={t("dash.tk.replyAria")}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) e.currentTarget.form?.requestSubmit();
                    }}
                  />
                  <button className="btn-primary" disabled={!reply.trim() && replyFiles.length === 0} aria-label={t("dash.tk.send")}><Send className="h-4 w-4 rtl:-scale-x-100" /></button>
                </div>
                <ImagePicker files={replyFiles} onChange={setReplyFiles} compact />
              </form>
            )}
          </>
        )}
      </div>

      <Modal open={newOpen} onClose={() => setNewOpen(false)} title={t("dash.tk.modal")}>
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setUploading(true);
            const r = await run(() => createTicket({ subject: draft.subject, category: draft.category as "SUPPORT", body: draft.body, serverId: draft.serverId || null }));
            if (r.ok && r.data) {
              const err = await uploadTicketImages(r.data.id, newFiles);
              if (err) toast("error", t("dash.tk.imgFail", { err }));
              setNewOpen(false);
              setDraft({ subject: "", category: "SUPPORT", body: "", serverId: "" });
              setNewFiles([]);
              router.push(`${basePath}?ticket=${r.data.id}`);
            }
            setUploading(false);
          }}
        >
          <label className="block"><span className="label">{t("dash.tk.subject")}</span><input className="input" value={draft.subject} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} required minLength={3} /></label>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="label">{t("dash.tk.category")}</span>
              <select className="input" value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })}>
                <option value="SUPPORT">{t("dash.tk.cat.SUPPORT")}</option>
                <option value="TECHNICAL">{t("dash.tk.cat.TECHNICAL")}</option>
                <option value="BILLING">{t("dash.tk.cat.BILLING")}</option>
              </select>
            </label>
            <label className="block">
              <span className="label">{t("dash.board.server")}</span>
              <select className="input" value={draft.serverId} onChange={(e) => setDraft({ ...draft, serverId: e.target.value })}>
                <option value="">{t("dash.tk.noServer")}</option>
                {servers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
          </div>
          <label className="block"><span className="label">{t("dash.tk.message")}</span><textarea className="input min-h-32" value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} required minLength={3} /></label>
          {draft.category === "BILLING" ? (
            <div className="rounded-xl border border-status-pending/30 bg-status-pending/10 p-3 text-sm text-status-pending" data-testid="payment-proof-checklist">
              <p className="font-semibold">{t("dash.tk.proofTitle")}</p>
              <ol className="mt-2 list-decimal space-y-1 ps-5 text-status-pending/90">
                {PAYMENT_PROOFS.map((p, i) => <li key={p}>{lang === "ar" ? t(`legal.proof${i + 1}`) : p}</li>)}
              </ol>
              <p className="mt-2 text-xs text-status-pending/70">{t("dash.tk.proofNote")}</p>
            </div>
          ) : (
            <p className="text-xs text-text-muted">{t("dash.tk.addFundsHint")}</p>
          )}
          <div>
            <span className="label">{t("dash.tk.screens")}</span>
            <ImagePicker files={newFiles} onChange={setNewFiles} />
          </div>
          <button className="btn-primary w-full" disabled={pending || uploading}>{uploading ? t("dash.tk.opening") : t("dash.tk.openBtn")}</button>
        </form>
      </Modal>
    </div>
  );
}
