"use client";

import { useEffect, useState } from "react";
import { Loader2, RotateCw } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { smartRestart } from "@/actions/tools";
import { restartSteps } from "@/lib/restart-plan";
import { cn } from "@/lib/utils";
import { useT } from "@/components/i18n-provider";
import { PanelCard } from "./tool-header";

const CHOICES = [15, 30, 60, 120] as const;

/** Warns players in game, saves the world, then restarts. The countdown runs on the server, so closing this page does not cancel it. */
export function SmartRestartCard({ serverId, running }: { serverId: string; running: boolean }) {
  const { t, lang } = useT();
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const [seconds, setSeconds] = useState<number>(30);
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [now, setNow] = useState(0);

  useEffect(() => {
    if (!endsAt) return;
    const tick = () => {
      setNow(Date.now());
      if (Date.now() > endsAt) setEndsAt(null);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [endsAt]);

  const left = endsAt ? Math.max(0, Math.ceil((endsAt - now) / 1000)) : 0;
  const marks = restartSteps(seconds).filter((s) => s.command !== "save-all").map((s) => seconds - s.atSeconds);

  async function start() {
    if (!(await confirm({ title: t("panel.tools.sr.confirmTitle", { n: seconds }), body: t("panel.tools.sr.confirmBody"), confirmLabel: t("panel.tools.sr.confirmBtn") }))) return;
    const r = await run(() => smartRestart(serverId, seconds), { refresh: false });
    if (r.ok) setEndsAt(Date.now() + (seconds + 6) * 1000);
  }

  return (
    <PanelCard className="space-y-4">
      <h3 className="font-semibold text-text-primary">{t("panel.tools.sr.title")}</h3>
      <p className="text-sm text-text-secondary">{t("panel.tools.sr.body")}</p>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("panel.tools.sr.aria")}>
        {CHOICES.map((s) => (
          <button key={s} role="radio" aria-checked={seconds === s} disabled={!!endsAt} onClick={() => setSeconds(s)} className={cn("min-h-11 rounded-lg border px-4 text-sm font-medium transition sm:min-h-9", seconds === s ? "border-accent-primary/50 bg-bg-elevated text-text-primary" : "border-border-subtle text-text-secondary hover:text-text-primary", endsAt && "opacity-50")}>{t("panel.tools.sr.sec", { n: s })}</button>
        ))}
      </div>
      <p className="text-xs text-text-secondary">{t("panel.tools.sr.marks", { marks: marks.join(lang === "ar" ? "، " : ", ") })}</p>
      <button className="btn-primary w-full max-sm:min-h-11 sm:w-auto" disabled={!running || pending || !!endsAt} onClick={() => void start()} data-testid="smart-restart">
        {pending || endsAt ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCw className="h-4 w-4" />}
        {endsAt ? t("panel.tools.sr.restarting", { n: left }) : t("panel.tools.sr.go")}
      </button>
      {!running && <p className="text-xs text-status-pending">{t("panel.tools.sr.notRunning")}</p>}
    </PanelCard>
  );
}
