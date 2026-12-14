"use client";

import { useState } from "react";
import { BellRing, CheckCircle2, Loader2 } from "lucide-react";
import { joinWaitlist } from "@/actions/lifecycle";
import type { StoreCapacity } from "@/lib/store-types";
import { capacityHeadline } from "./capacity-badge";
import { translate, type Lang } from "@/lib/i18n-dict";

/** Shown wherever ordering is blocked: collects email for the "spot opened" notification. */
export function WaitlistForm({ capacity, preview, compact, lang = "en" }: { capacity: StoreCapacity; preview?: boolean; compact?: boolean; lang?: Lang }) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [state, setState] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className={compact ? "space-y-3" : "mx-auto max-w-xl rounded-2xl border border-red-500/30 bg-red-500/5 p-6 text-start"}>
      {!compact && (
        <>
          <div className="flex items-center gap-2 text-lg font-bold text-white">
            <BellRing className="h-5 w-5 text-red-300" /> {capacityHeadline(capacity, lang)}
          </div>
          <p className="mt-1 text-sm text-zinc-300">{translate(lang, "waitlist.title")}</p>
        </>
      )}
      {state?.ok ? (
        <p className="mt-4 flex items-center gap-2 rounded-xl bg-emerald-500/10 px-3 py-2 text-sm text-emerald-300"><CheckCircle2 className="h-4 w-4" /> {state.text}</p>
      ) : (
        <form
          className="mt-4 flex flex-wrap gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (preview) return;
            setBusy(true);
            const r = await joinWaitlist({ email, name: name || undefined });
            setBusy(false);
            setState(r.ok ? { ok: true, text: r.message ?? "You're on the list!" } : { ok: false, text: r.error });
          }}
        >
          <input className="input min-w-40 flex-1" placeholder={translate(lang, "waitlist.name")} value={name} onChange={(e) => setName(e.target.value)} aria-label="Name" />
          <input className="input min-w-52 flex-[2]" type="email" required placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email for waitlist" />
          <button className="btn-primary" disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : translate(lang, "waitlist.notify")}</button>
          {state && !state.ok && <p className="w-full text-sm text-red-300">{state.text}</p>}
        </form>
      )}
    </div>
  );
}
