"use client";

import { useEffect, useState } from "react";
import { ArrowUpCircle, Loader2 } from "lucide-react";
import { Slider } from "@/components/ui/primitives";
import { useAction } from "@/components/ui/use-action";
import { previewUpgrade, upgradeServer } from "@/actions/advanced";
import { formatMoney } from "@/lib/money";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { HelpTip } from "@/components/ui/help-tip";
import { upgradeBreakdown } from "@/lib/upgrade-quote";
import { useT } from "@/components/i18n-provider";
import { localizeMessage } from "@/lib/error-i18n";

type Preview = { charge: number; refund: number; newMonthly: number; monthlyDelta: number; daysLeft: number; reason: string | null; minRam: number; maxRam: number; cpuCores: number; wallet: number };

/** Change RAM / CPU mid-month: pay or get back only the difference for the days left. */
export function UpgradeWizard({ serverId, ramGb, cpuCores, currency }: { serverId: string; ramGb: number; cpuCores: number; currency: string }) {
  const { t, rich, lang } = useT();
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const [ram, setRam] = useState(ramGb);
  const [p, setP] = useState<Preview | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    setLoading(true);
    const timer = setTimeout(async () => {
      const r = await previewUpgrade(serverId, ram);
      setLoading(false);
      if (r.ok && r.data) setP(r.data as Preview);
    }, 250);
    return () => clearTimeout(timer);
  }, [serverId, ram]);
  const cpu = p?.cpuCores ?? cpuCores;
  const changed = ram !== ramGb;
  return (
    <div className="card card-pad space-y-4" data-testid="upgrade-wizard">
      <h3 className="flex items-center gap-2 text-lg font-semibold text-text-primary"><ArrowUpCircle className="h-5 w-5 text-accent-fg" /> {t("panel.tools.up.title")} <HelpTip label={t("panel.tools.up.helpLabel")}>{t("panel.tools.up.help")}</HelpTip></h3>
      <p className="text-sm text-text-secondary">{t("panel.tools.up.body")}</p>
      <div className="space-y-2">
        <Slider label={t("panel.tools.up.ram")} suffix={t("panel.tools.up.gb")} min={Math.min(ramGb, p?.minRam ?? 1)} max={Math.max(ramGb, p?.maxRam ?? ramGb)} value={ram} onChange={setRam} />
        <p className="text-xs text-text-secondary" data-testid="upgrade-auto-cpu">{rich("panel.tools.up.auto", { cpu })}</p>
      </div>
      <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <div className="rounded-xl bg-bg-elevated p-3"><div className="text-xs text-text-secondary">{t("panel.tools.up.daysLeft")}</div><div className="font-semibold tabular-nums text-text-primary">{p?.daysLeft ?? "-"}</div></div>
        <div className="rounded-xl bg-bg-elevated p-3"><div className="text-xs text-text-secondary">{p && p.refund > 0 ? t("panel.tools.up.credit") : t("panel.tools.up.pay")}</div><div dir="ltr" className="font-semibold tabular-nums text-text-primary text-start">{p ? formatMoney(p.refund > 0 ? p.refund : p.charge, currency) : "-"}</div></div>
        <div className="rounded-xl bg-bg-elevated p-3"><div className="text-xs text-text-secondary">{t("panel.tools.up.newMonthly")}</div><div dir="ltr" className="font-semibold tabular-nums text-text-primary text-start">{p ? formatMoney(p.newMonthly, currency) : "-"}</div></div>
        <div className="rounded-xl bg-bg-elevated p-3"><div className="text-xs text-text-secondary">{t("panel.tools.up.wallet")}</div><div dir="ltr" className="font-semibold tabular-nums text-text-primary text-start">{p ? formatMoney(p.wallet, currency) : "-"}</div></div>
      </div>
      {p && changed && !p.reason && <Breakdown p={p} currency={currency} />}
      {p?.reason && changed && <p className="rounded-xl bg-status-pending/10 px-3 py-2 text-sm text-status-pending">{localizeMessage(lang, p.reason)}</p>}
      <button
        className="btn-primary"
        disabled={!changed || pending || loading || !!p?.reason}
        onClick={async () => (await confirm({ title: t("panel.tools.up.confirmTitle", { ram, cpu }), body: p ? (p.refund > 0 ? t("panel.tools.up.confirmRefund", { amount: `\u2066${formatMoney(p.refund, currency)}\u2069` }) : t("panel.tools.up.confirmCharge", { amount: `\u2066${formatMoney(p.charge, currency)}\u2069` })) : undefined, confirmLabel: t("panel.tools.up.apply"), danger: false })) && run(() => upgradeServer(serverId, ram))}
      >
        {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {t("panel.tools.up.apply")}
      </button>
    </div>
  );
}

function Breakdown({ p, currency }: { p: Preview; currency: string }) {
  const { t } = useT();
  const b = upgradeBreakdown(p);
  const days = b.daysLeft;
  const lineLabels = [
    t(days === 1 ? "panel.tools.up.lineOld1" : "panel.tools.up.lineOld", { n: days }),
    t(days === 1 ? "panel.tools.up.lineNew1" : "panel.tools.up.lineNew", { n: days }),
    t(b.net >= 0 ? "panel.tools.up.lineCharged" : "panel.tools.up.lineCredited"),
  ];
  return (
    <div data-testid="upgrade-breakdown" className="space-y-3 rounded-xl border border-border-subtle bg-bg-inset shadow-[inset_0_1px_0_var(--glass-highlight)] p-4 text-sm">
      <div>
        <div className="mb-1 flex justify-between text-xs text-text-secondary"><span>{t("panel.tools.up.daysRemaining")}</span><span dir="ltr" className="tabular-nums">{b.daysLeft} / 30</span></div>
        <div className="h-2 overflow-hidden rounded-full bg-bg-elevated"><div className="h-full rounded-full bg-accent-primary transition-all" style={{ width: `${b.remainingPct}%` }} /></div>
      </div>
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-lg bg-bg-elevated p-2"><div className="text-[11px] text-text-secondary">{t("panel.tools.up.oldDaily")}</div><div dir="ltr" className="font-semibold tabular-nums text-text-primary">{formatMoney(b.oldDaily, currency)}</div></div>
        <div className="rounded-lg bg-bg-elevated p-2"><div className="text-[11px] text-text-secondary">{t("panel.tools.up.newDaily")}</div><div dir="ltr" className="font-semibold tabular-nums text-text-primary">{formatMoney(b.newDaily, currency)}</div></div>
        <div className="rounded-lg bg-bg-elevated p-2"><div className="text-[11px] text-text-secondary">{t("panel.tools.up.perDay")}</div><div dir="ltr" className={`font-semibold tabular-nums ${b.dailyDelta > 0 ? "text-status-pending" : "text-accent-fg"}`}>{b.dailyDelta > 0 ? "+" : ""}{formatMoney(b.dailyDelta, currency)}</div></div>
      </div>
      <ul className="divide-y divide-border-subtle">
        {b.lines.map((l, i) => (
          <li key={i} className={`flex justify-between py-1.5 ${i === 2 ? "font-semibold text-text-primary" : "text-text-secondary"}`}><span>{lineLabels[i] ?? l.label}</span><span dir="ltr" className="tabular-nums">{i === 2 && l.amount < 0 ? "−" : ""}{formatMoney(Math.abs(l.amount), currency)}</span></li>
        ))}
      </ul>
    </div>
  );
}
