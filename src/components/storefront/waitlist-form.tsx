"use client";

import { useState } from "react";
import { BellRing, CheckCircle2, Loader2 } from "lucide-react";
import { joinWaitlist } from "@/actions/lifecycle";
import { translate, type Lang } from "@/lib/i18n-dict";

/** Shown wherever ordering is blocked: collects email for the "spot opened" notification. */
export function WaitlistForm({ preview, compact, lang = "en" }: { preview?: boolean; compact?: boolean; lang?: Lang }) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [state, setState] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className={compact ? "space-y-3" : "glass-sand mx-auto max-w-xl p-5 text-start sm:p-6"}>
      {!compact && (
        <>
          <div className="flex items-center gap-2 text-lg font-semibold text-text-primary">
            <BellRing className="h-5 w-5 shrink-0 text-status-pending" /> <h2 className="min-w-0">{translate(lang, "waitlist.heading")}</h2>
          </div>
          <p className="mt-1 text-sm text-text-primary">{translate(lang, "waitlist.title")}</p>
        </>
      )}
      {state?.ok ? (
        <p className="mt-4 flex items-center gap-2 rounded-xl border border-status-pending/20 bg-status-pending/[0.12] px-3 py-2 text-sm text-text-primary"><CheckCircle2 className="h-4 w-4" /> {state.text}</p>
      ) : (
        <form
          className="mt-4 flex flex-wrap gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (preview) return;
            setBusy(true);
            const r = await joinWaitlist({ email, name: name || undefined });
            setBusy(false);
            setState(r.ok ? { ok: true, text: r.message ?? translate(lang, "waitlist.ok") } : { ok: false, text: r.error });
          }}
        >
          <input className="input min-h-11 min-w-40 flex-1" placeholder={translate(lang, "waitlist.name")} value={name} onChange={(e) => setName(e.target.value)} aria-label={translate(lang, "waitlist.nameLabel")} />
          <input className="input min-h-11 min-w-52 flex-[2]" type="email" required placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} aria-label={translate(lang, "waitlist.emailLabel")} />
          <button className="btn-sand min-h-11" disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : translate(lang, "waitlist.notify")}</button>
          {state && !state.ok && <p className="w-full text-sm text-status-offline">{state.text}</p>}
        </form>
      )}
    </div>
  );
}
