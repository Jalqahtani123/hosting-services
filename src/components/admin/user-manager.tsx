"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Crown, Eye, EyeOff, KeyRound, Loader2, Minus, Plus, Search, ShieldCheck, UserX, UserCheck, Trash2 } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { useConfirm, usePrompt } from "@/components/ui/confirm-dialog";
import { DELETION_REASON_MIN } from "@/lib/account-deletion";
import { Drawer, Field, Tabs, CopyButton } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/ui/status";
import { adminAdjustWallet, adminResetPassword, adminUpdateProfile, getUserDetail, setUserLimits, updateUserRoleAction, setUserStatus, setStaffActiveAction, updateStaffPermissionsAction, deleteUserPermanentlyAction, type UserDetail } from "@/actions/admin/users";
import { OptimisticToggle } from "@/components/ui/optimistic-toggle";
import { PermissionMatrix } from "@/components/admin/permission-matrix";
import { CreateStaffButton } from "@/components/admin/staff-create";
import { normalizePermissions, STAFF_PRESETS, type StaffPermissionSet } from "@/lib/rbac-types";
import { permissionsEqual } from "@/lib/staff-input";
import { toMajor } from "@/lib/money";
import { adminResetTwoFactor, adminRevokeSessions } from "@/actions/security";
import { formatMoney } from "@/lib/money";
import { StaffPreviewButton } from "@/components/admin/staff-preview-button";
import { ServerAccessPicker } from "@/components/admin/server-access-picker";
import { normalizeServerAccess, type StaffServerAccess } from "@/lib/staff-server-access";
import { cn, dateTime, shortDate } from "@/lib/utils";

type Row = { id: string; name: string | null; email: string; role: string; status: string; isActive: boolean; staffTitle: string | null; isRoot: boolean; walletBalance: number | null; totalSpent: number | null; servers: number; providers: string[]; createdAt: string };

function Hidden() {
  return <span className="badge border border-line bg-white/5 text-zinc-400" title="Your Admin has not granted access to this"><EyeOff className="h-3 w-3" /> Hidden by Admin</span>;
}

const PROVIDER_STYLE: Record<string, string> = { google: "bg-sky-500/15 text-sky-300", apple: "bg-zinc-200/15 text-zinc-100", email: "bg-emerald-500/15 text-emerald-300" };

export function UserManager({ isAdmin, viewerId, canInspect, currency, users, total, filters }: { isAdmin: boolean; viewerId: string; canInspect: boolean; currency: string; users: Row[]; total: number; filters: { q: string; role: string; status: string; provider: string } }) {
  const router = useRouter();
  const [f, setF] = useState(filters);
  const [openId, setOpenId] = useState<string | null>(null);

  function apply(next = f) {
    const qs = new URLSearchParams(Object.entries(next).filter(([, v]) => v));
    router.push(`/admin/users${qs.size ? `?${qs}` : ""}`);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="display text-2xl">Users & wallets</h1>
          <p className="text-sm text-zinc-400">{total} user(s). Click a row to open the {isAdmin ? "wallet & account" : "read-only account"} drawer.{!isAdmin && " Some details are hidden by your Admin."}</p>
        </div>
        {isAdmin && <CreateStaffButton />}
      </div>
      <div className="flex flex-wrap gap-2" data-testid="role-chips">
        {([["", "All"], ["USER", "Customers"], ["STAFF", "Staff"]] as const).map(([v, label]) => (
          <button key={label} type="button" onClick={() => { const next = { ...f, role: v }; setF(next); apply(next); }} className={cn("rounded-full border px-3.5 py-1 text-sm font-medium transition", f.role === v ? "border-white/40 bg-white/[0.07] text-zinc-200" : "border-line text-zinc-300 hover:bg-white/5")}>{label}</button>
        ))}
      </div>
      <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); apply(); }}>
        <div className="relative min-w-64 flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
          <input className="input pl-9" placeholder="Search name, email or Discord…" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} aria-label="Search users" />
        </div>
        {([
          ["status", ["", "ACTIVE", "SUSPENDED"], "All statuses"],
          ["provider", ["", "google", "apple", "email"], "All providers"],
        ] as const).map(([key, opts, all]) => (
          <select key={key} className="input !w-auto" value={f[key]} onChange={(e) => { const next = { ...f, [key]: e.target.value }; setF(next); apply(next); }} aria-label={key}>
            {opts.map((o) => <option key={o} value={o}>{o || all}</option>)}
          </select>
        ))}
        <button className="btn-ghost">Search</button>
      </form>
      <div className="card table-scroll">
        <table className="data-table min-w-[44rem]">
          <thead><tr><th className="sticky-col">User</th><th>Sign-in</th><th>Role</th><th>Servers</th><th className="text-right">Wallet</th><th>Status</th><th>Joined</th></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className="cursor-pointer hover:bg-white/5" onClick={() => setOpenId(u.id)}>
                <td className="sticky-col max-w-[11rem] sm:max-w-[16rem]"><div className="truncate font-medium text-white">{u.name ?? "-"}</div><div className="truncate text-xs text-zinc-500">{u.email}</div></td>
                <td><div className="flex flex-wrap gap-1">{u.providers.map((p) => <span key={p} className={cn("badge capitalize", PROVIDER_STYLE[p] ?? "bg-white/10")}>{p}</span>)}</div></td>
                <td>
                  <div className="flex flex-wrap items-center gap-1">
                    {u.role === "ADMIN" ? <span className="badge border border-red-500/30 bg-red-500/15 text-red-300"><Crown className="h-3 w-3" /> OWNER</span> : u.role === "STAFF" ? <span className="badge border border-sky-500/30 bg-sky-500/15 text-sky-300">STAFF{u.staffTitle ? ` · ${u.staffTitle}` : ""}</span> : <StatusBadge status="USER" />}
                    {(!u.isActive || u.status === "SUSPENDED") && <span className="badge border border-orange-500/30 bg-orange-500/15 text-orange-300">Suspended</span>}
                  </div>
                </td>
                <td className="tabular-nums">{u.servers}</td>
                <td className="text-right">
                  {u.walletBalance === null ? <Hidden /> : (
                    <>
                      <div className="font-mono">{formatMoney(u.walletBalance, currency)}</div>
                      {u.role === "USER" && u.totalSpent !== null && u.totalSpent > 0 && <span className="badge mt-0.5 bg-emerald-500/10 text-emerald-300" title="Lifetime value: total spent on servers, renewals and upgrades" data-testid="user-ltv">LTV {formatMoney(u.totalSpent, currency)}</span>}
                    </>
                  )}
                </td>
                <td><StatusBadge status={u.status} /></td>
                <td className="text-xs text-zinc-400">{shortDate(u.createdAt)}</td>
              </tr>
            ))}
            {users.length === 0 && <tr><td colSpan={7} className="py-8 text-center text-zinc-500">No users match these filters.</td></tr>}
          </tbody>
        </table>
      </div>
      <Drawer open={!!openId} onClose={() => setOpenId(null)} title="User details">
        {openId && <UserDrawer key={openId} userId={openId} isAdmin={isAdmin} canInspect={canInspect} isSelf={openId === viewerId} currency={currency} onDeleted={() => setOpenId(null)} />}
      </Drawer>
    </div>
  );
}

function UserDrawer({ userId, isAdmin, canInspect, isSelf, currency, onDeleted }: { userId: string; isAdmin: boolean; canInspect: boolean; isSelf: boolean; currency: string; onDeleted: () => void }) {
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const prompt = usePrompt();
  const [u, setU] = useState<UserDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<"wallet" | "account" | "profile">("wallet");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [profile, setProfile] = useState({ name: "", email: "", discordUsername: "" });
  const [newPw, setNewPw] = useState("");
  const [resetLink, setResetLink] = useState<string | null>(null);
  const [suspendServers, setSuspendServers] = useState(true);
  const [limits, setLimits] = useState({ maxOrderAmount: "", maxWalletCap: "" });
  const [perms, setPerms] = useState<StaffPermissionSet>(normalizePermissions({}));
  const [savedPerms, setSavedPerms] = useState<StaffPermissionSet>(normalizePermissions({}));
  const [title, setTitle] = useState("");
  const [access, setAccess] = useState<StaffServerAccess>(normalizeServerAccess({}));
  const [savedAccess, setSavedAccess] = useState<StaffServerAccess>(normalizeServerAccess({}));

  async function load() {
    const r = await getUserDetail(userId);
    if (r.ok && r.data) {
      setU(r.data);
      const np = normalizePermissions(r.data.staffPermissions);
      setPerms(np);
      setSavedPerms(np);
      setTitle(r.data.staffTitle ?? "");
      const na = normalizeServerAccess(r.data.serverAccess ?? {});
      setAccess(na);
      setSavedAccess(na);
      setProfile({ name: r.data.name ?? "", email: r.data.email, discordUsername: r.data.discordUsername ?? "" });
      setLimits({
        maxOrderAmount: r.data.maxOrderAmount === null ? "" : String(toMajor(r.data.maxOrderAmount)),
        maxWalletCap: r.data.maxWalletCap === null ? "" : String(toMajor(r.data.maxWalletCap)),
      });
    } else if (!r.ok) setErr(r.error);
  }
  useEffect(() => {
    void load();
  }, [userId]); // eslint-disable-line react-hooks/exhaustive-deps

  const accessDirty = access.serverAccessMode !== savedAccess.serverAccessMode || access.allowedServerIds.slice().sort().join(",") !== savedAccess.allowedServerIds.slice().sort().join(",");
  async function deleteForever() {
    if (!u) return;
    const reason = await prompt({ title: "Delete account permanently", body: <>Their servers, files and DNS are removed and they are told by email (and Discord when linked). This cannot be undone. Enter the <b>Admin Reason</b> they will be sent.</>, label: `Admin Reason (min ${DELETION_REASON_MIN} characters)`, placeholder: "e.g. Repeated terms of service violations", confirmLabel: "Continue", maxLength: 500 });
    if (reason === null) return;
    if (reason.trim().length < DELETION_REASON_MIN) {
      await run(async () => ({ ok: false as const, error: `The Admin Reason needs at least ${DELETION_REASON_MIN} characters` }), { refresh: false });
      return;
    }
    if (!(await confirm({ title: `Permanently delete ${u.email}?`, body: "Type the account's email to confirm. Servers and personal data are erased; payment history is kept anonymously.", confirmLabel: "Delete Account Permanently", typed: u.email }))) return;
    const r = await run(() => deleteUserPermanentlyAction(userId, reason), { refresh: true });
    if (r.ok) onDeleted();
  }

  if (err) return <p className="text-red-400">{err}</p>;
  if (!u) return <Loader2 className="h-6 w-6 animate-spin text-zinc-500" />;

  async function adjust(direction: "credit" | "debit") {
    const r = await run(() => adminAdjustWallet(userId, Number(amount), direction, note));
    if (r.ok) {
      setAmount("");
      setNote("");
      await load();
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <span className="flex h-12 w-12 items-center justify-center rounded-full border border-line bg-surface2 text-lg font-bold text-zinc-200">{(u.name ?? u.email).charAt(0).toUpperCase()}</span>
        <div className="min-w-0">
          <div className="truncate text-base font-semibold text-white">{u.name ?? u.email}</div>
          <div className="truncate text-sm text-zinc-400">{u.email}</div>
          <div className="mt-1 flex flex-wrap gap-1">{u.role === "ADMIN" ? <span className="badge border border-red-500/30 bg-red-500/15 text-red-300"><Crown className="h-3 w-3" /> OWNER</span> : u.role === "STAFF" ? <span className="badge border border-sky-500/30 bg-sky-500/15 text-sky-300">STAFF{u.staffTitle ? ` · ${u.staffTitle}` : ""}</span> : <StatusBadge status="USER" />}<StatusBadge status={u.status} />{!u.isActive && <span className="badge border border-orange-500/30 bg-orange-500/15 text-orange-300">Suspended</span>}{u.providers.map((p) => <span key={p} className={cn("badge capitalize", PROVIDER_STYLE[p] ?? "bg-white/10")}>{p}</span>)}</div>
        </div>
      </div>
      <div className="rounded-2xl bg-surface p-4">
        <div className="text-xs text-zinc-300">Wallet balance</div>
        {u.walletBalance === null ? <div className="mt-1"><Hidden /></div> : <div className="text-3xl font-black text-white">{formatMoney(u.walletBalance, currency)}</div>}
        {u.role === "USER" && u.totalSpent !== null && <div className="mt-1 text-xs text-zinc-300">Lifetime value <b className="text-white">{formatMoney(u.totalSpent, currency)}</b> · {u.servers.length} active server(s)</div>}
      </div>
      {canInspect && u.role === "USER" && (
        <Link href={`/admin/users/${u.id}/view`} className="btn-ghost w-full" data-testid="inspect-panel"><Eye className="h-4 w-4" /> Inspect panel (read-only)</Link>
      )}
      <Tabs tabs={[{ id: "wallet", label: "Wallet" }, { id: "account", label: "Role & access" }, ...(isAdmin ? [{ id: "profile" as const, label: "Profile" }] : [])]} value={tab} onChange={setTab} />

      {tab === "wallet" && (
        <div className="space-y-4">
          {isAdmin && (
            <div className="space-y-2 rounded-xl border border-line p-3">
              <div className="grid grid-cols-[120px_1fr] gap-2">
                <input className="input font-mono" type="number" min="0.01" step="0.01" placeholder={currency} value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Amount" />
                <input className="input" placeholder="Reason note (e.g. Goodwill credit for ticket #104)" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Reason" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button className="btn-primary" disabled={pending || !amount || !note.trim()} onClick={() => adjust("credit")}><Plus className="h-4 w-4" /> Add Credit</button>
                <button className="btn-danger" disabled={pending || !amount || !note.trim()} onClick={() => adjust("debit")}><Minus className="h-4 w-4" /> Deduct Credit</button>
              </div>
            </div>
          )}
          {isAdmin && <form
            className="space-y-2 rounded-xl border border-line p-3"
            onSubmit={async (e) => {
              e.preventDefault();
              const p = (v: string) => (v.trim() === "" ? null : Number(v));
              const r = await run(() => setUserLimits(userId, { maxOrderAmount: p(limits.maxOrderAmount), maxWalletCap: p(limits.maxWalletCap) }));
              if (r.ok) await load();
            }}
          >
            <div className="text-sm font-semibold text-white">Spend limits for this customer</div>
            <p className="text-xs text-zinc-500">Leave blank to use the global limits from the Command center.</p>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="label">Max order ({currency})</span>
                <input className="input font-mono" type="number" min={0} step="0.5" value={limits.maxOrderAmount} disabled={!isAdmin} onChange={(e) => setLimits({ ...limits, maxOrderAmount: e.target.value })} placeholder="global" aria-label="Max order amount" />
              </label>
              <label className="block">
                <span className="label">Max wallet ({currency})</span>
                <input className="input font-mono" type="number" min={0} step="0.5" value={limits.maxWalletCap} disabled={!isAdmin} onChange={(e) => setLimits({ ...limits, maxWalletCap: e.target.value })} placeholder="global" aria-label="Max wallet balance" />
              </label>
            </div>
            <button className="btn-ghost btn-sm" disabled={pending}>Save limits</button>
          </form>}
          <div>
            <div className="mb-2 text-xs uppercase tracking-wide text-zinc-500">Transaction log</div>
            <ul className="divide-y divide-line text-sm">
              {u.transactions.map((t) => (
                <li key={t.id} className="flex items-start justify-between gap-3 py-2">
                  <span className="min-w-0">
                    <span className="block text-zinc-200">{t.note ?? (t.amount === null ? "Transaction" : t.type)}</span>
                    <span className="text-xs text-zinc-500">{t.type} · {dateTime(t.createdAt)}{t.actor ? ` · by ${t.actor}` : ""}</span>
                  </span>
                  <span className="shrink-0 text-right">
                    {t.amount === null || t.balanceAfter === null ? <Hidden /> : (
                      <>
                        <span className={cn("block font-mono", t.amount >= 0 ? "text-emerald-400" : "text-red-400")}>{t.amount >= 0 ? "+" : ""}{formatMoney(t.amount, currency)}</span>
                        <span className="text-[11px] text-zinc-500">bal {formatMoney(t.balanceAfter, currency)}</span>
                      </>
                    )}
                  </span>
                </li>
              ))}
              {u.transactions.length === 0 && <li className="py-3 text-zinc-500">No transactions.</li>}
            </ul>
          </div>
        </div>
      )}

      {tab === "account" && (
        <div className="space-y-4">
          <Field label="Role">
            {u.role === "ADMIN" ? (
              <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-sm text-red-200" data-testid="owner-lock">
                <Crown className="h-4 w-4" /> <b>Owner</b> <span className="text-xs text-red-300/80">· locked, the Owner account cannot be changed or duplicated</span>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {([["USER", "Customer (USER)"], ["STAFF", "Staff Member (STAFF)"]] as const).map(([r, label]) => (
                  <button key={r} disabled={!isAdmin || pending || isSelf} onClick={async () => { if (u.role === r) return; const res = await run(() => updateUserRoleAction(userId, r)); if (res.ok) await load(); }} className={cn("rounded-xl border px-3 py-2 text-sm font-semibold", u.role === r ? "border-white/40 bg-white/[0.07] text-zinc-200" : "border-line text-zinc-300 hover:bg-white/5 disabled:opacity-40")} data-testid={`role-${r}`}>
                    <ShieldCheck className="mr-1 inline h-3.5 w-3.5" />{label}
                  </button>
                ))}
              </div>
            )}
          </Field>
          {isAdmin && u.role === "STAFF" && (
            <div className="space-y-4 rounded-2xl border border-line p-4" data-testid="staff-editor">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-white">Account active</div>
                  <div className="text-xs text-zinc-500">Switching off signs them out of every device immediately.</div>
                </div>
                <span data-testid="staff-active-toggle">
                  <OptimisticToggle checked={u.isActive} label={u.isActive ? "Active" : "Suspended"} action={(v) => setStaffActiveAction(userId, v)} onDone={() => void load()} />
                </span>
              </div>
              <Field label="Title"><input className="input" value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Support lead" aria-label="Staff title" /></Field>
              <PermissionMatrix value={perms} onChange={setPerms} baseline={savedPerms} />
              <ServerAccessPicker value={access} onChange={setAccess} presetLabel={perms.presetName === "CUSTOM" ? "Custom" : STAFF_PRESETS[perms.presetName].label} />
              <StaffPreviewButton perms={perms} access={access} />
              {(!permissionsEqual(perms, savedPerms) || accessDirty || title !== (u.staffTitle ?? "")) && (
                <div className="sticky bottom-0 -mx-4 -mb-4 flex items-center justify-between gap-2 rounded-b-2xl border-t border-line bg-zinc-950/95 px-4 py-3 backdrop-blur" data-testid="save-permissions-bar">
                  <span className="text-xs text-zinc-400">Unsaved changes</span>
                  <span className="flex gap-2">
                    <button className="btn-ghost btn-sm" onClick={() => { setPerms(savedPerms); setAccess(savedAccess); setTitle(u.staffTitle ?? ""); }}>Discard</button>
                    <button className="btn-primary btn-sm" disabled={pending} data-testid="save-permissions" onClick={async () => { const r = await run(() => updateStaffPermissionsAction(userId, perms.presetName, perms, title, access)); if (r.ok) await load(); }}>Save permissions</button>
                  </span>
                </div>
              )}
            </div>
          )}
          {isAdmin && !isSelf && u.role === "USER" && (
            <div className="space-y-2 rounded-xl border border-line p-3">
              <div className="text-sm font-semibold text-white">Account status</div>
              {u.status === "ACTIVE" ? (
                <>
                  <label className="flex items-center gap-2 text-sm text-zinc-300"><input type="checkbox" checked={suspendServers} onChange={(e) => setSuspendServers(e.target.checked)} className="accent-[var(--brand)]" /> Also suspend their servers</label>
                  <button className="btn-danger w-full" disabled={pending} onClick={async () => { if (await confirm({ title: "Suspend this account?", body: "They are signed out immediately.", confirmLabel: "Suspend account" })) { const r = await run(() => setUserStatus(userId, "SUSPENDED", suspendServers)); if (r.ok) await load(); } }}><UserX className="h-4 w-4" /> Suspend account</button>
                </>
              ) : (
                <button className="btn-primary w-full" disabled={pending} onClick={async () => { const r = await run(() => setUserStatus(userId, "ACTIVE")); if (r.ok) await load(); }}><UserCheck className="h-4 w-4" /> Reactivate account</button>
              )}
            </div>
          )}
          {isAdmin && !isSelf && u.role !== "ADMIN" && !u.isRoot && (
            <div className="space-y-2 rounded-xl border border-red-500/30 p-3" data-testid="delete-account-card">
              <div className="text-sm font-semibold text-white">Danger zone</div>
              <button className="btn-danger w-full" disabled={pending} data-testid="delete-account" onClick={() => void deleteForever()}><Trash2 className="h-4 w-4" /> Delete Account Permanently</button>
            </div>
          )}
          {isAdmin && u.role !== "ADMIN" && (
            <div className="space-y-2 rounded-xl border border-line p-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-white"><KeyRound className="h-4 w-4" /> Password reset</div>
              <button className="btn-ghost w-full" disabled={pending} onClick={async () => { const r = await run(() => adminResetPassword(userId, "link")); if (r.ok && r.data?.link) setResetLink(r.data.link); }}>Generate & email reset link</button>
              {resetLink && <div className="break-all"><CopyButton value={resetLink} label="Copy reset link" /></div>}
              <div className="flex flex-wrap items-center gap-2 border-t border-white/5 pt-2 text-xs text-zinc-400">
                <span>2FA: <b className={u.totpEnabled ? "text-emerald-300" : "text-zinc-300"}>{u.totpEnabled ? "on" : "off"}</b> · {u.activeSessions} active session(s)</span>
                {u.totpEnabled && <button className="btn-ghost btn-sm" disabled={pending} onClick={async () => { if (await confirm({ title: "Reset two-factor authentication?", body: "Their 2FA is removed and they are signed out everywhere.", confirmLabel: "Reset 2FA" })) { const r = await run(() => adminResetTwoFactor(userId)); if (r.ok) await load(); } }}>Reset 2FA</button>}
                {u.activeSessions > 0 && <button className="btn-ghost btn-sm" disabled={pending} onClick={async () => { const r = await run(() => adminRevokeSessions(userId)); if (r.ok) await load(); }}>Sign out everywhere</button>}
              </div>
              <div className="flex gap-2">
                <input className="input" type="text" placeholder="…or set a new password" value={newPw} onChange={(e) => setNewPw(e.target.value)} aria-label="New password" />
                <button className="btn-ghost" disabled={pending || newPw.length < 8} onClick={async () => { const r = await run(() => adminResetPassword(userId, "set", newPw)); if (r.ok) setNewPw(""); }}>Set</button>
              </div>
            </div>
          )}
          <div>
            <div className="mb-2 text-xs uppercase tracking-wide text-zinc-500">Servers ({u.servers.length})</div>
            <ul className="space-y-1 text-sm">
              {u.servers.map((s) => (
                <li key={s.id} className="flex items-center justify-between rounded-lg bg-white/5 px-3 py-2">
                  {canInspect ? <Link href={`/dashboard/servers/${s.id}`} className="text-zinc-200 hover:text-zinc-200">{s.name}</Link> : <span className="text-zinc-200">{s.name}</span>}
                  <span className="flex items-center gap-2 text-xs text-zinc-400">{s.ramGb} GB <StatusBadge status={s.status} /></span>
                </li>
              ))}
            </ul>
          </div>
          <p className="text-xs text-zinc-500">Joined {dateTime(u.createdAt)} · last login {dateTime(u.lastLoginAt)}</p>
        </div>
      )}

      {tab === "profile" && isAdmin && (
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); const r = await run(() => adminUpdateProfile(userId, { ...profile, discordUsername: profile.discordUsername || null })); if (r.ok) await load(); }}>
          <Field label="Name"><input className="input" value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} disabled={!isAdmin} /></Field>
          <Field label="Email"><input className="input" type="email" value={profile.email} onChange={(e) => setProfile({ ...profile, email: e.target.value })} disabled={!isAdmin} /></Field>
          <Field label="Discord username"><input className="input" value={profile.discordUsername} onChange={(e) => setProfile({ ...profile, discordUsername: e.target.value })} disabled={!isAdmin} /></Field>
          {isAdmin && <button className="btn-primary w-full" disabled={pending}>Save profile</button>}
        </form>
      )}
    </div>
  );
}
