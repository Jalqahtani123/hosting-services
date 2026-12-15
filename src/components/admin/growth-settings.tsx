"use client";

import { useState } from "react";
import { Bell, Gift, HardDrive, MemoryStick, Megaphone, Save } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { Field, Toggle } from "@/components/ui/primitives";
import { saveGrowthSettings } from "@/actions/admin/core";
import { toMajor } from "@/lib/money";

export type GrowthSettings = {
  referralReward: number;
  referralFriendBonus: number;
  promoBarEnabled: boolean;
  promoBarText: string;
  promoBarTextAr: string;
  promoBarCode: string;
  alertRamPercent: number;
  alertTpsBelow: number;
  diskGuardMinGb: number;
  ramGuardMinFreeGb: number;
  hostFreeRamGb: number;
  disk: { freeGb: number; totalGb: number; path: string } | null;
};

export function GrowthSettingsCard({ initial, currency, codes }: { initial: GrowthSettings; currency: string; codes: string[] }) {
  const { run, pending } = useAction();
  const [d, setD] = useState({ ...initial, referralReward: toMajor(initial.referralReward), referralFriendBonus: toMajor(initial.referralFriendBonus) });
  const set = <K extends keyof typeof d>(k: K, v: (typeof d)[K]) => setD((x) => ({ ...x, [k]: v }));
  const num = (v: string) => (v === "" ? 0 : Number(v));
  return (
    <form
      className="grid gap-4 lg:grid-cols-2"
      data-testid="growth-settings"
      onSubmit={(e) => {
        e.preventDefault();
        void run(() =>
          saveGrowthSettings({
            referralReward: d.referralReward,
            referralFriendBonus: d.referralFriendBonus,
            promoBarEnabled: d.promoBarEnabled,
            promoBarText: d.promoBarText,
            promoBarTextAr: d.promoBarTextAr,
            promoBarCode: d.promoBarCode,
            alertRamPercent: d.alertRamPercent,
            alertTpsBelow: d.alertTpsBelow,
            diskGuardMinGb: d.diskGuardMinGb,
            ramGuardMinFreeGb: d.ramGuardMinFreeGb,
          }),
        );
      }}
    >
      <div className="card card-pad space-y-3">
        <h2 className="flex items-center gap-2 font-bold text-white"><Gift className="h-4 w-4 text-brand" /> Referrals</h2>
        <p className="text-xs text-zinc-400">Customers share <code>?ref=CODE</code> links. When a referred friend places their first paid order, both wallets are credited once.</p>
        <div className="grid grid-cols-2 gap-3">
          <Field label={`Referrer reward (${currency})`}><input className="input" type="number" min={0} step="0.01" value={d.referralReward} onChange={(e) => set("referralReward", num(e.target.value))} /></Field>
          <Field label={`Friend bonus (${currency})`}><input className="input" type="number" min={0} step="0.01" value={d.referralFriendBonus} onChange={(e) => set("referralFriendBonus", num(e.target.value))} /></Field>
        </div>
      </div>
      <div className="card card-pad space-y-3">
        <h2 className="flex items-center gap-2 font-bold text-white"><Megaphone className="h-4 w-4 text-brand" /> Storefront promo bar</h2>
        <Toggle checked={d.promoBarEnabled} onChange={(v) => set("promoBarEnabled", v)} label="Show the promo bar on the storefront" />
        <Field label="Text (English)"><input className="input" maxLength={160} value={d.promoBarText} onChange={(e) => set("promoBarText", e.target.value)} placeholder="Eid offer — 25% off your first month!" /></Field>
        <Field label="Text (Arabic)"><input className="input" dir="rtl" maxLength={160} value={d.promoBarTextAr} onChange={(e) => set("promoBarTextAr", e.target.value)} placeholder="عرض العيد — خصم 25% على أول شهر!" /></Field>
        <Field label="Promo code" hint="The bar hides itself automatically once this code is used up, expired or disabled.">
          <select className="input" value={d.promoBarCode} onChange={(e) => set("promoBarCode", e.target.value)}>
            <option value="">— none —</option>
            {codes.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </Field>
      </div>
      <div className="card card-pad space-y-3">
        <h2 className="flex items-center gap-2 font-bold text-white"><Bell className="h-4 w-4 text-brand" /> Server health alerts</h2>
        <p className="text-xs text-zinc-400">Owners get a notification (with a link to the Lag Profiler) after two bad checks in a row; at most once an hour per server.</p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="High RAM above (%)"><input className="input" type="number" min={50} max={100} value={d.alertRamPercent} onChange={(e) => set("alertRamPercent", num(e.target.value))} /></Field>
          <Field label="Low TPS below"><input className="input" type="number" min={1} max={20} value={d.alertTpsBelow} onChange={(e) => set("alertTpsBelow", num(e.target.value))} /></Field>
        </div>
      </div>
      <div className="card card-pad space-y-3">
        <h2 className="flex items-center gap-2 font-bold text-white"><HardDrive className="h-4 w-4 text-brand" /> ZimaOS host disk guard</h2>
        <p className="text-xs text-zinc-400">New orders pause automatically when free disk on the host drops below this floor.</p>
        <Field label="Minimum free disk (GB)"><input className="input" type="number" min={0} value={d.diskGuardMinGb} onChange={(e) => set("diskGuardMinGb", num(e.target.value))} /></Field>
        {initial.disk && <p className="text-xs tabular-nums text-zinc-400">Now: {initial.disk.freeGb} GB free of {initial.disk.totalGb} GB on <code>{initial.disk.path}</code></p>}
      </div>
      <div className="card card-pad space-y-3">
        <h2 className="flex items-center gap-2 font-bold text-white"><MemoryStick className="h-4 w-4 text-brand" /> ZimaOS host RAM guard</h2>
        <p className="text-xs text-zinc-400">New orders pause automatically when the host has less free RAM than this floor. 0 turns the guard off.</p>
        <Field label="Minimum free host RAM (GB)"><input className="input" data-testid="ram-guard-floor" type="number" min={0} max={1024} value={d.ramGuardMinFreeGb} onChange={(e) => set("ramGuardMinFreeGb", num(e.target.value))} /></Field>
        <p className="text-xs tabular-nums text-zinc-400">Now: {initial.hostFreeRamGb} GB free (os.freemem — excludes reclaimable cache on some hosts)</p>
      </div>
      <div className="lg:col-span-2">
        <button className="btn-primary" disabled={pending}><Save className="h-4 w-4" /> Save growth & alert settings</button>
      </div>
    </form>
  );
}
