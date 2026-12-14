"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { KeyRound, Loader2, Minus, Plus, Search, ShieldCheck, UserX, UserCheck } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { Drawer, Field, Tabs, CopyButton } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/ui/status";
import { adminAdjustWallet, adminResetPassword, adminUpdateProfile, getUserDetail, setUserLimits, setUserRole, setUserStatus, type UserDetail } from "@/actions/admin/users";
import { toMajor } from "@/lib/money";
import { adminResetTwoFactor, adminRevokeSessions } from "@/actions/security";
import { formatMoney } from "@/lib/money";
import { cn, dateTime, shortDate } from "@/lib/utils";

type Row = { id: string; name: string | null; email: string; role: string; status: string; walletBalance: number; servers: number; providers: string[]; createdAt: string };

const PROVIDER_STYLE: Record<string, string> = { google: "bg-sky-500/15 text-sky-300", apple: "bg-zinc-200/15 text-zinc-100", email: "bg-emerald-500/15 text-emerald-300" };

export function UserManager({ isAdmin, viewerId, currency, users, total, filters }: { isAdmin: boolean; viewerId: string; currency: string; users: Row[]; total: number; filters: { q: string; role: string; status: string; provider: string } }) {
  const router = useRouter();
  const [f, setF] = useState(filters);
  const [openId, setOpenId] = useState<string | null>(null);

  function apply(next = f) {
    const qs = new URLSearchParams(Object.entries(next).filter(([, v]) => v));
    router.push(`/admin/users${qs.size ? `?${qs}` : ""}`);
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-black text-white">Users & wallets</h1>
        <p className="text-sm text-zinc-400">{total} user(s). Click a row to open the wallet & account drawer.</p>
      </div>
      <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); apply(); }}>
        <div className="relative min-w-64 flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
          <input className="input pl-9" placeholder="Search name, email or Discord…" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} aria-label="Search users" />
        </div>
        {([
          ["role", ["", "USER", "STAFF", "ADMIN"], "All roles"],
          ["status", ["", "ACTIVE", "SUSPENDED"], "All statuses"],
          ["provider", ["", "google", "apple", "email"], "All providers"],
        ] as const).map(([key, opts, all]) => (
          <select key={key} className="input !w-auto" value={f[key]} onChange={(e) => { const next = { ...f, [key]: e.target.value }; setF(next); apply(next); }} aria-label={key}>
            {opts.map((o) => <option key={o} value={o}>{o || all}</option>)}
          </select>
        ))}
        <button className="btn-ghost">Search</button>
      </form>
      <div className="card overflow-x-auto">
        <table className="data-table">
          <thead><tr><th>User</th><th>Sign-in</th><th>Role</th><th>Servers</th><th className="text-right">Wallet</th><th>Status</th><th>Joined</th></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className="cursor-pointer hover:bg-white/5" onClick={() => setOpenId(u.id)}>
                <td><div className="font-medium text-white">{u.name ?? "—"}</div><div className="text-xs text-zinc-500">{u.email}</div></td>
                <td><div className="flex flex-wrap gap-1">{u.providers.map((p) => <span key={p} className={cn("badge capitalize", PROVIDER_STYLE[p] ?? "bg-white/10")}>{p}</span>)}</div></td>
                <td><StatusBadge status={u.role} /></td>
                <td>{u.servers}</td>
                <td className="text-right font-mono">{formatMoney(u.walletBalance, currency)}</td>
                <td><StatusBadge status={u.status} /></td>
                <td className="text-xs text-zinc-400">{shortDate(u.createdAt)}</td>
              </tr>
            ))}
            {users.length === 0 && <tr><td colSpan={7} className="py-8 text-center text-zinc-500">No users match these filters.</td></tr>}
          </tbody>
        </table>
      </div>
      <Drawer open={!!openId} onClose={() => setOpenId(null)} title="User details">
        {openId && <UserDrawer key={openId} userId={openId} isAdmin={isAdmin} isSelf={openId === viewerId} currency={currency} />}
      </Drawer>
    </div>
  );
}

function UserDrawer({ userId, isAdmin, isSelf, currency }: { userId: string; isAdmin: boolean; isSelf: boolean; currency: string }) {
  const { run, pending } = useAction();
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

  async function load() {
    const r = await getUserDetail(userId);
    if (r.ok && r.data) {
      setU(r.data);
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
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-brand to-accent text-lg font-bold text-zinc-950">{(u.name ?? u.email).charAt(0).toUpperCase()}</span>
        <div className="min-w-0">
          <div className="truncate text-lg font-bold text-white">{u.name ?? u.email}</div>
          <div className="truncate text-sm text-zinc-400">{u.email}</div>
          <div className="mt-1 flex gap-1"><StatusBadge status={u.role} /><StatusBadge status={u.status} />{u.providers.map((p) => <span key={p} className={cn("badge capitalize", PROVIDER_STYLE[p] ?? "bg-white/10")}>{p}</span>)}</div>
        </div>
      </div>
      <div className="rounded-2xl bg-gradient-to-br from-brand/15 to-accent/15 p-4">
        <div className="text-xs text-zinc-300">Wallet balance</div>
        <div className="text-3xl font-black text-white">{formatMoney(u.walletBalance, currency)}</div>
      </div>
      <Tabs tabs={[{ id: "wallet", label: "Wallet" }, { id: "account", label: "Role & access" }, { id: "profile", label: "Profile" }]} value={tab} onChange={setTab} />

      {tab === "wallet" && (
        <div className="space-y-4">
          {isAdmin && (
            <div className="space-y-2 rounded-xl border border-white/10 p-3">
              <div className="grid grid-cols-[120px_1fr] gap-2">
                <input className="input font-mono" type="number" min="0.01" step="0.01" placeholder={currency} value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Amount" />
                <input className="input" placeholder="Reason note (e.g. Received transfer via Discord ticket #104)" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Reason" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button className="btn-primary" disabled={pending || !amount || !note.trim()} onClick={() => adjust("credit")}><Plus className="h-4 w-4" /> Add Credit</button>
                <button className="btn-danger" disabled={pending || !amount || !note.trim()} onClick={() => adjust("debit")}><Minus className="h-4 w-4" /> Deduct Credit</button>
              </div>
            </div>
          )}
          <form
            className="space-y-2 rounded-xl border border-white/10 p-3"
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
            {isAdmin && <button className="btn-ghost btn-sm" disabled={pending}>Save limits</button>}
          </form>
          <div>
            <div className="mb-2 text-xs uppercase tracking-wide text-zinc-500">Transaction log</div>
            <ul className="divide-y divide-white/5 text-sm">
              {u.transactions.map((t) => (
                <li key={t.id} className="flex items-start justify-between gap-3 py-2">
                  <span className="min-w-0">
                    <span className="block text-zinc-200">{t.note ?? t.type}</span>
                    <span className="text-xs text-zinc-500">{t.type} · {dateTime(t.createdAt)}{t.actor ? ` · by ${t.actor}` : ""}</span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className={cn("block font-mono", t.amount >= 0 ? "text-emerald-400" : "text-red-400")}>{t.amount >= 0 ? "+" : ""}{formatMoney(t.amount, currency)}</span>
                    <span className="text-[11px] text-zinc-500">bal {formatMoney(t.balanceAfter, currency)}</span>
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
            <div className="grid grid-cols-3 gap-2">
              {(["USER", "STAFF", "ADMIN"] as const).map((r) => (
                <button key={r} disabled={!isAdmin || pending || (isSelf && r !== "ADMIN")} onClick={async () => { const res = await run(() => setUserRole(userId, r)); if (res.ok) await load(); }} className={cn("rounded-xl border px-3 py-2 text-sm font-semibold", u.role === r ? "border-brand bg-brand/15 text-brand" : "border-white/10 text-zinc-300 hover:bg-white/5 disabled:opacity-40")}>
                  <ShieldCheck className="mr-1 inline h-3.5 w-3.5" />{r}
                </button>
              ))}
            </div>
          </Field>
          {isAdmin && !isSelf && (
            <div className="space-y-2 rounded-xl border border-white/10 p-3">
              <div className="text-sm font-semibold text-white">Account status</div>
              {u.status === "ACTIVE" ? (
                <>
                  <label className="flex items-center gap-2 text-sm text-zinc-300"><input type="checkbox" checked={suspendServers} onChange={(e) => setSuspendServers(e.target.checked)} className="accent-[var(--brand)]" /> Also suspend their servers</label>
                  <button className="btn-danger w-full" disabled={pending} onClick={async () => { if (confirm("Suspend this account? They are signed out immediately.")) { const r = await run(() => setUserStatus(userId, "SUSPENDED", suspendServers)); if (r.ok) await load(); } }}><UserX className="h-4 w-4" /> Suspend account</button>
                </>
              ) : (
                <button className="btn-primary w-full" disabled={pending} onClick={async () => { const r = await run(() => setUserStatus(userId, "ACTIVE")); if (r.ok) await load(); }}><UserCheck className="h-4 w-4" /> Reactivate account</button>
              )}
            </div>
          )}
          {isAdmin && (
            <div className="space-y-2 rounded-xl border border-white/10 p-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-white"><KeyRound className="h-4 w-4" /> Password reset</div>
              <button className="btn-ghost w-full" disabled={pending} onClick={async () => { const r = await run(() => adminResetPassword(userId, "link")); if (r.ok && r.data?.link) setResetLink(r.data.link); }}>Generate & email reset link</button>
              {resetLink && <div className="break-all"><CopyButton value={resetLink} label="Copy reset link" /></div>}
              <div className="flex flex-wrap items-center gap-2 border-t border-white/5 pt-2 text-xs text-zinc-400">
                <span>2FA: <b className={u.totpEnabled ? "text-emerald-300" : "text-zinc-300"}>{u.totpEnabled ? "on" : "off"}</b> · {u.activeSessions} active session(s)</span>
                {u.totpEnabled && <button className="btn-ghost btn-sm" disabled={pending} onClick={async () => { if (confirm("Remove this user's 2FA and sign them out everywhere?")) { const r = await run(() => adminResetTwoFactor(userId)); if (r.ok) await load(); } }}>Reset 2FA</button>}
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
                  <Link href={`/dashboard/servers/${s.id}`} className="text-zinc-200 hover:text-brand">{s.name}</Link>
                  <span className="flex items-center gap-2 text-xs text-zinc-400">{s.ramGb} GB <StatusBadge status={s.status} /></span>
                </li>
              ))}
            </ul>
          </div>
          <p className="text-xs text-zinc-500">Joined {dateTime(u.createdAt)} · last login {dateTime(u.lastLoginAt)}</p>
        </div>
      )}

      {tab === "profile" && (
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
