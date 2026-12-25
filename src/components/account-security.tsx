"use client";

import { ipLabel } from "@/lib/ip-label";
import { dateTime } from "@/lib/utils";
import { useState } from "react";
import { KeyRound, Laptop, Loader2, LogOut, ShieldCheck, ShieldOff, Smartphone } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { CopyButton } from "@/components/ui/primitives";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { TimeAgo } from "@/components/time-ago";
import { confirmTwoFactor, disableTwoFactor, regenerateBackupCodes, revokeOtherSessions, revokeSession, startTwoFactorSetup, type TwoFactorSetup } from "@/actions/security";
import { loginWithProvider } from "@/actions/auth";

export type SessionRow = { id: string; userAgent: string | null; ip: string | null; createdAt: string; lastSeenAt: string; current: boolean };

function device(ua: string | null) {
  if (!ua) return "Unknown device";
  const os = /iPhone|iPad/.test(ua) ? "iPhone / iPad" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "Device";
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  return `${browser} on ${os}`;
}

function BackupCodes({ codes }: { codes: string[] }) {
  return (
    <div className="rounded-xl border border-status-pending/30 bg-status-pending/10 p-4" data-testid="backup-codes">
      <p className="mb-2 text-sm font-semibold text-status-pending">Save these backup codes now, each works once if you lose your phone. They won&apos;t be shown again.</p>
      <div className="grid grid-cols-2 gap-1 font-mono text-sm text-text-primary sm:grid-cols-4">{codes.map((c) => <span key={c}>{c}</span>)}</div>
      <div className="mt-2"><CopyButton value={codes.join("\n")} label="Copy all" /></div>
    </div>
  );
}

/** Sessions shown before the "Show all" disclosure (the list arrives newest first). */
export const SESSION_PREVIEW = 5;

export function AccountSecurity({ totpEnabled, backupLeft, sessions, discord }: { totpEnabled: boolean; backupLeft: number; sessions: SessionRow[]; discord: { enabled: boolean; linked: boolean } }) {
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const [setup, setSetup] = useState<TwoFactorSetup | null>(null);
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? sessions : sessions.slice(0, SESSION_PREVIEW);

  return (
    <div className="space-y-6">
      <div className="card card-pad space-y-4" data-testid="twofactor-card">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-text-primary"><Smartphone className="h-5 w-5 text-text-primary" /> Two-factor authentication</h2>
            <p className="text-sm text-text-secondary">After your password (or Google / Discord), we&apos;ll ask for a 6-digit code from an authenticator app.</p>
          </div>
          <span className={totpEnabled ? "badge bg-status-online/15 text-status-online" : "badge bg-text-primary/10 text-text-secondary"}>{totpEnabled ? <><ShieldCheck className="h-3 w-3" /> On</> : "Off"}</span>
        </div>
        {codes && <BackupCodes codes={codes} />}
        {!totpEnabled && !setup && (
          <button
            className="btn-primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const r = await startTwoFactorSetup();
              setBusy(false);
              if (r.ok && r.data) setSetup(r.data);
            }}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />} Set up 2FA
          </button>
        )}
        {!totpEnabled && setup && (
          <div className="grid gap-4 sm:grid-cols-[220px_1fr]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={setup.qr} alt="QR code for your authenticator app" width={220} height={220} className="rounded-xl bg-text-primary p-2" />
            <form
              className="space-y-3"
              onSubmit={async (e) => {
                e.preventDefault();
                const r = await run(() => confirmTwoFactor(code));
                if (r.ok && r.data) {
                  setCodes(r.data.backupCodes);
                  setSetup(null);
                  setCode("");
                }
              }}
            >
              <ol className="list-decimal space-y-1 ps-5 text-sm text-text-secondary">
                <li>Scan the QR code with your authenticator app.</li>
                <li>Can&apos;t scan? Enter this key: <span className="font-mono text-text-primary" data-testid="totp-secret">{setup.secret}</span> <CopyButton value={setup.secret} /></li>
                <li>Type the 6-digit code it shows:</li>
              </ol>
              <input className="input w-40 text-center font-mono text-lg tracking-widest" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} placeholder="123456" aria-label="Authenticator code" />
              <button className="btn-primary" disabled={pending || code.length !== 6}>Turn on 2FA</button>
            </form>
          </div>
        )}
        {totpEnabled && (
          <div className="flex flex-wrap items-center gap-2">
            <input className="input w-44 font-mono" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Code or backup code" aria-label="Code to confirm" />
            <button className="btn-ghost btn-sm" disabled={pending || !code} onClick={async () => { const r = await run(() => regenerateBackupCodes(code)); if (r.ok && r.data) { setCodes(r.data.backupCodes); setCode(""); } }}>
              <KeyRound className="h-3.5 w-3.5" /> New backup codes
            </button>
            <button className="btn-ghost btn-sm hover:!text-status-offline" disabled={pending || !code} onClick={async () => { if (await confirm({ title: "Turn off two-factor authentication?", body: "Your account will be protected by your password only.", confirmLabel: "Turn off 2FA" })) await run(() => disableTwoFactor(code)).then(() => setCode("")); }}>
              <ShieldOff className="h-3.5 w-3.5" /> Turn off
            </button>
            <span className="text-xs text-text-muted tabular-nums">{backupLeft} backup code(s) left</span>
          </div>
        )}
      </div>

      {discord.enabled && (
        <div className="card card-pad flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-text-primary">Discord</h2>
            <p className="text-sm text-text-secondary">{discord.linked ? "Linked, you get the Client role in our Discord while you have an active server." : "Link Discord to sign in with it and get the Client role in our server."}</p>
          </div>
          {discord.linked ? (
            <span className="badge bg-[#5865F2]/20 text-[#aab3ff]">Linked</span>
          ) : (
            <form action={loginWithProvider}>
              <input type="hidden" name="provider" value="discord" />
              <input type="hidden" name="callbackUrl" value="/dashboard/account" />
              <button className="btn bg-[#5865F2] text-text-primary hover:bg-[#4752c4]">Link Discord</button>
            </form>
          )}
        </div>
      )}

      <div className="card card-pad space-y-3" data-testid="sessions-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-semibold text-text-primary"><Laptop className="h-5 w-5 text-text-primary" /> Where you&apos;re signed in</h2>
          {sessions.some((s) => !s.current) && (
            <button className="btn-ghost btn-sm" disabled={pending} onClick={async () => { if (await confirm({ title: "Sign out every other device?", body: "Every session except this one will be signed out.", confirmLabel: "Sign out others", danger: false })) await run(() => revokeOtherSessions()); }}>
              <LogOut className="h-3.5 w-3.5" /> Sign out all others
            </button>
          )}
        </div>
        {sessions.length === 0 ? (
          <p className="text-sm text-text-secondary">No recorded sessions.</p>
        ) : (
          <ul id="sessions-list" className="divide-y divide-border-subtle">
            {visible.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                <div className="min-w-0">
                  <div className="font-medium text-text-primary">{device(s.userAgent)} {s.current && <span className="badge ms-1 bg-text-primary/[0.07] text-text-primary">This device</span>}</div>
                  <div className="text-xs text-text-muted">{ipLabel(s.ip)} · signed in <TimeAgo date={s.createdAt} /> · active <TimeAgo date={s.lastSeenAt} /></div>
                </div>
                {!s.current && <button className="btn-ghost btn-sm" disabled={pending} aria-label={`Sign out session: ${device(s.userAgent)}, last active ${dateTime(s.lastSeenAt)}`} onClick={() => run(() => revokeSession(s.id))}>Sign out</button>}
              </li>
            ))}
          </ul>
        )}
        {sessions.length > SESSION_PREVIEW && (
          <button type="button" className="btn-ghost btn-sm" aria-expanded={showAll} aria-controls="sessions-list" onClick={() => setShowAll((v) => !v)} data-testid="sessions-toggle">
            {showAll ? "Show fewer sessions" : `Show all ${sessions.length} sessions`}
          </button>
        )}
      </div>
    </div>
  );
}
