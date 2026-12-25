"use client";

import { useState } from "react";
import { CheckCircle2, CircleDashed, Loader2, MinusCircle, Radar, TriangleAlert, XCircle } from "lucide-react";
import { CopyButton } from "@/components/ui/primitives";
import { probeJoinability } from "@/actions/probe";
import { connectAddresses } from "@/lib/connect-address";
import type { CheckState, JoinabilityResult } from "@/lib/joinability";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import type { CtrlServer } from "../server/types";
import { useT } from "@/components/i18n-provider";

const STATE_ICON: Record<CheckState, React.ReactNode> = {
  pass: <CheckCircle2 className="h-4 w-4 text-status-online" />,
  warn: <TriangleAlert className="h-4 w-4 text-status-pending" />,
  fail: <XCircle className="h-4 w-4 text-status-offline" />,
  skip: <MinusCircle className="h-4 w-4 text-text-secondary" />,
};
const HEADLINE_TONE = { ok: "text-status-online", partial: "text-status-pending", down: "text-status-offline" } as const;

/** One-click "Test connection" button + result checklist (calls the probeJoinability server action). */
export function TestConnection({ serverId }: { serverId: string }) {
  const { t } = useT();
  const toast = useToast();
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<JoinabilityResult | null>(null);
  async function run() {
    setPending(true);
    try {
      const res = await probeJoinability(serverId);
      if (res.ok && res.data) setResult(res.data);
      else if (!res.ok) toast("error", res.error);
    } catch {
      toast("error", t("panel.conn.fail"));
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="min-w-0 space-y-3" data-testid="test-connection">
      <button type="button" className="btn-ghost btn-sm w-full sm:w-auto" onClick={run} disabled={pending} data-testid="test-connection-button">
        {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Radar className="h-3.5 w-3.5" />} {pending ? t("panel.conn.testing") : result ? t("panel.conn.again") : t("panel.conn.test")}
      </button>
      {pending && !result && (
        <ul className="space-y-1.5" aria-live="polite">
          {["reach", "domain", "motd", "players", "version"].map((l) => (
            <li key={l} className="flex items-center gap-2 text-sm text-text-secondary"><CircleDashed className="h-4 w-4 animate-pulse motion-reduce:animate-none" /> {t(`panel.conn.step.${l}`)}</li>
          ))}
        </ul>
      )}
      {result && (
        <div dir="ltr" lang="en" className={cn("space-y-2 transition-opacity", pending && "opacity-60")} data-testid="test-connection-result" data-overall={result.overall} aria-live="polite">
          <p className={cn("text-sm font-semibold", HEADLINE_TONE[result.overall])}>{result.headline}</p>
          <ul className="space-y-1.5">
            {result.items.map((i) => (
              <li key={i.id} className="flex min-w-0 items-start gap-2 text-sm" data-testid={`probe-${i.id}`} data-state={i.state}>
                <span className="mt-0.5 shrink-0">{STATE_ICON[i.state]}</span>
                <span className="min-w-0">
                  <span className="font-medium text-text-primary">{i.label}</span>
                  <span className="block break-words text-xs text-text-secondary">{i.detail}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Domain + numeric IP:port with 1-click copy, optionally followed by the Test connection checklist. */
export function ConnectAddresses({ server, domainSuffix, withTest = false }: { server: CtrlServer; domainSuffix: string; withTest?: boolean }) {
  const { t } = useT();
  const a = connectAddresses(server, domainSuffix);
  return (
    <div className="min-w-0 space-y-3" data-testid="connect-addresses">
      <dl className="space-y-2 text-sm">
        <div className="min-w-0">
          <dt className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-text-secondary">{t("panel.conn.domain")}</dt>
          <dd className="min-w-0" dir="ltr">{a.domain ? <CopyButton className="font-mono" value={a.domain} /> : <span dir="auto" className="text-xs text-text-secondary">{t("panel.conn.noDomain")}</span>}</dd>
        </div>
        <div className="min-w-0">
          <dt className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-text-secondary">{t("panel.conn.ipPort")}</dt>
          <dd className="min-w-0" dir="ltr">
            {a.numeric ? (a.masked ? <span className="num font-mono text-xs text-text-secondary" dir="ltr">{a.numeric}</span> : <CopyButton className="font-mono" value={a.numeric} />) : <span dir="auto" className="text-xs text-text-secondary">{t("panel.addrPending")}</span>}
          </dd>
        </div>
      </dl>
      {withTest && <TestConnection serverId={server.id} />}
    </div>
  );
}
