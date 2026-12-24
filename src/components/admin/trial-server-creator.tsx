"use client";

import { useEffect, useState } from "react";
import { Gift, Search } from "lucide-react";
import { Field, Toggle } from "@/components/ui/primitives";
import { useAction } from "@/components/ui/use-action";
import { SectionCard } from "@/components/admin/kit";
import { createTrialServerAction, searchTrialUsers, trialPoolRamLeft, type TrialUserHit } from "@/actions/admin/trial";
import { TRIAL_DURATIONS, TRIAL_SOFTWARE, TRIAL_SOFTWARE_LABEL, trialVersions, type TrialSoftware } from "@/lib/trial";

const NUM = (v: string) => (v.trim() === "" ? NaN : Number(v));

export function TrialServerCreator() {
  const { run, pending } = useAction();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<TrialUserHit[]>([]);
  const [owner, setOwner] = useState<TrialUserHit | null>(null);
  const [poolLeft, setPoolLeft] = useState<number | null>(null);
  const [f, setF] = useState({
    name: "", ramGb: "4", vcpu: "2", diskGb: "20", backupSlots: "2", maxPlayers: "20", software: "PAPER" as TrialSoftware, version: "",
    freeTrial: true, label: "", duration: "7", renewalQar: "",
  });
  const versions = trialVersions(f.software);
  const version = versions.includes(f.version) ? f.version : versions[0] ?? "";

  useEffect(() => {
    let alive = true;
    void trialPoolRamLeft().then((r) => alive && r.ok && r.data && setPoolLeft(r.data.remainingRamGb));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (owner || q.trim().length < 2) {
      setHits([]);
      return;
    }
    let alive = true;
    const t = setTimeout(() => void searchTrialUsers(q).then((r) => alive && setHits(r.ok ? r.data ?? [] : [])), 250);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [q, owner]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!owner) return;
    const renewal = f.renewalQar.trim() === "" ? undefined : Math.round(NUM(f.renewalQar) * 100);
    const r = await run(() =>
      createTrialServerAction({
        ownerId: owner.id,
        name: f.name,
        ramGb: NUM(f.ramGb),
        vcpu: NUM(f.vcpu),
        diskGb: NUM(f.diskGb),
        backupSlots: NUM(f.backupSlots),
        maxPlayers: NUM(f.maxPlayers),
        software: f.software,
        version,
        freeTrial: f.freeTrial,
        label: f.label,
        durationDays: f.duration === "none" ? null : (Number(f.duration) as 3 | 7 | 14 | 30),
        renewalMinor: renewal,
      }),
    );
    if (r.ok) {
      setOwner(null);
      setQ("");
      setF((p) => ({ ...p, name: "", label: "" }));
      void trialPoolRamLeft().then((x) => x.ok && x.data && setPoolLeft(x.data.remainingRamGb));
    }
  }

  const num = (k: "ramGb" | "vcpu" | "diskGb" | "backupSlots" | "maxPlayers", label: string, hint?: string, min = 1) => (
    <Field label={label} hint={hint}>
      <input className="input" type="number" inputMode="numeric" min={min} step={1} required value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} data-testid={`trial-${k}`} />
    </Field>
  );

  return (
    <form onSubmit={submit} className="space-y-4" data-testid="trial-creator">
      <SectionCard title="Owner" icon={<Search className="h-4 w-4" />}>
        {owner ? (
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="min-w-0 truncate text-text-primary">{owner.label} <span className="text-text-secondary">{owner.email}</span></span>
            <button type="button" className="btn-ghost btn-sm" onClick={() => setOwner(null)}>Change</button>
          </div>
        ) : (
          <div className="relative">
            <input className="input" placeholder="Search by email or username" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search user" data-testid="trial-user-search" />
            {hits.length > 0 && (
              <ul className="mt-2 divide-y divide-border-subtle rounded-xl border border-border-subtle">
                {hits.map((h) => (
                  <li key={h.id}>
                    <button type="button" className="flex min-h-11 w-full items-center justify-between gap-2 px-3 text-start text-sm hover:bg-bg-elevated" onClick={() => setOwner(h)}>
                      <span className="truncate text-text-primary">{h.label}</span>
                      <span className="truncate text-xs text-text-secondary">{h.email}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </SectionCard>

      <SectionCard title="Server" icon={<Gift className="h-4 w-4" />}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Server name"><input className="input" required minLength={3} maxLength={40} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} data-testid="trial-name" /></Field>
          <Field label="Software / preset">
            <select className="input" value={f.software} onChange={(e) => setF({ ...f, software: e.target.value as TrialSoftware })} data-testid="trial-software">
              {TRIAL_SOFTWARE.map((s) => <option key={s} value={s}>{TRIAL_SOFTWARE_LABEL[s]}</option>)}
            </select>
          </Field>
          <Field label="Version">
            <select className="input" value={version} onChange={(e) => setF({ ...f, version: e.target.value })} data-testid="trial-version">
              {versions.map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
          </Field>
          {num("ramGb", "RAM (GB)", poolLeft === null ? undefined : `${poolLeft} GB free in the pool. Counts against the Max RAM Pool.`)}
          {num("vcpu", "vCPU cores")}
          {num("diskGb", "NVMe disk (GB)")}
          {num("backupSlots", "Backup slots", undefined, 0)}
          {num("maxPlayers", "Player cap")}
        </div>
      </SectionCard>

      <SectionCard title="Billing & expiry">
        <div className="space-y-3">
          <Toggle checked={f.freeTrial} onChange={(v) => setF({ ...f, freeTrial: v })} label="Free Trial / Complimentary Grant (0 QAR)" />
          {f.freeTrial ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Internal admin label" hint="Only admins see this, e.g. 7-Day Discord Trial">
                <input className="input" maxLength={80} value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} data-testid="trial-label" />
              </Field>
              <Field label="Duration" hint="When it ends the server is paused, never deleted">
                <select className="input" value={f.duration} onChange={(e) => setF({ ...f, duration: e.target.value })} data-testid="trial-duration">
                  {TRIAL_DURATIONS.map((d) => <option key={d} value={d}>{d} days</option>)}
                  <option value="none">No expiry</option>
                </select>
              </Field>
              <Field label="Renewal price (QAR / 30 days)" hint="Optional. Empty uses the plan formula for this RAM.">
                <input className="input" type="number" min={0} step="0.01" value={f.renewalQar} onChange={(e) => setF({ ...f, renewalQar: e.target.value })} data-testid="trial-renewal" />
              </Field>
            </div>
          ) : (
            <p className="text-xs text-text-secondary">Created at 0 QAR for the first 30 days, then it renews from the owner&apos;s wallet like any server.</p>
          )}
        </div>
      </SectionCard>

      <div className="flex justify-end">
        <button className="btn-primary min-h-11" disabled={pending || !owner} data-testid="trial-submit">Create server</button>
      </div>
    </form>
  );
}
