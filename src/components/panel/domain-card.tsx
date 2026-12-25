"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Globe, Loader2, XCircle } from "lucide-react";
import { CopyButton } from "@/components/ui/primitives";
import { HelpTip } from "@/components/ui/help-tip";
import { useAction } from "@/components/ui/use-action";
import { checkServerSubdomain, setServerSubdomain } from "@/actions/domain";
import { connectAddresses } from "@/lib/connect-address";
import { normalizeSubdomainInput, RENAME_LIMIT, SUBDOMAIN_MAX, SUBDOMAIN_MIN, validateSubdomain } from "@/lib/subdomain-rules";
import { useT } from "@/components/i18n-provider";
import { localizeMessage } from "@/lib/error-i18n";
import type { CtrlServer } from "../server/types";
import { DnsBadge } from "./dns-badge";

type Check = { state: "idle" | "checking" | "ok" | "same" | "bad"; reason?: string };

/** Billing & Domain → "Domain": current <name>.<suffix>, live availability, optimistic save. */
export function DomainCard({ server, domainSuffix, canEdit, isStaff }: { server: CtrlServer; domainSuffix: string; canEdit: boolean; isStaff: boolean }) {
  const { t, lang, rich } = useT();
  const iso = (s: string) => (lang === "ar" ? `\u2066${s}\u2069` : s);
  const { run, pending } = useAction();
  const [current, setCurrent] = useState<string | null>(server.subdomain);
  const [dnsStatus, setDnsStatus] = useState<string | null>(server.dnsStatus);
  const [draft, setDraft] = useState(server.subdomain ?? "");
  const [check, setCheck] = useState<Check>({ state: "idle" });
  const seq = useRef(0);

  // follow server truth after router.refresh()
  useEffect(() => {
    setCurrent(server.subdomain);
    setDnsStatus(server.dnsStatus);
  }, [server.subdomain, server.dnsStatus]);

  // debounced LIVE availability (the server's own current name counts as free)
  useEffect(() => {
    const name = draft;
    if (!name || name === current) {
      setCheck(name && name === current ? { state: "same" } : { state: "idle" });
      return;
    }
    const local = validateSubdomain(name);
    if (local) {
      setCheck({ state: "bad", reason: local });
      return;
    }
    setCheck({ state: "checking" });
    const mine = ++seq.current;
    const timer = setTimeout(async () => {
      const res = await checkServerSubdomain(server.id, name);
      if (mine !== seq.current) return; // a newer keystroke superseded this answer
      setCheck(res.current ? { state: "same" } : res.available ? { state: "ok" } : { state: "bad", reason: res.reason });
    }, 400);
    return () => clearTimeout(timer);
  }, [draft, current, server.id]);

  const shown = connectAddresses({ subdomain: current, numericIp: server.numericIp, port: server.port }, domainSuffix);
  const canSave = canEdit && check.state === "ok" && !pending;

  async function save() {
    const next = draft;
    const prev = { current, dnsStatus };
    setCurrent(next); // optimistic: show the new name immediately, "syncing" until the server answers
    setDnsStatus("PENDING");
    const res = await run(() => setServerSubdomain(server.id, next));
    if (!res.ok) {
      setCurrent(prev.current);
      setDnsStatus(prev.dnsStatus);
    } else if (res.data) {
      setCurrent(res.data.subdomain);
      setDnsStatus(res.data.dnsStatus);
    }
  }

  return (
    <div className="card card-pad min-w-0 space-y-4" data-testid="domain-card">
      <h3 className="flex items-center gap-2 text-lg font-semibold text-text-primary">
        <Globe className="h-5 w-5 text-accent-fg" /> {t("panel.tools.dom.title")}
        <HelpTip label={t("panel.tools.dom.helpLabel")}>{rich("panel.tools.dom.help", { suffix: domainSuffix, n: RENAME_LIMIT })}</HelpTip>
      </h3>
      <div className="min-w-0 space-y-2">
        <div className="text-xs text-text-secondary">{t("panel.tools.dom.current")}</div>
        {shown.domain ? (
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <CopyButton className="font-mono" value={shown.domain} />
            <DnsBadge server={{ ...server, subdomain: current, dnsStatus }} isStaff={isStaff} />
          </div>
        ) : (
          <p className="text-sm text-text-secondary">{t("panel.tools.dom.none")}</p>
        )}
        {shown.numeric && (
          <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-text-secondary">
            {t("panel.tools.dom.alwaysWorks")} {shown.masked ? <span className="num font-mono text-text-secondary" dir="ltr">{shown.numeric}</span> : <CopyButton className="font-mono" value={shown.numeric} />}
          </div>
        )}
      </div>
      {server.dnsAutomation === false ? (
        <p className="rounded-xl border border-border-subtle bg-bg-elevated px-3 py-2 text-sm text-text-secondary" data-testid="domain-coming-soon">{t("panel.tools.dom.soon", { via: shown.numeric ? iso(shown.numeric) : t("panel.tools.dom.soonFallback") })}</p>
      ) : canEdit ? (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (canSave) void save(); }}>
          <label className="label" htmlFor="domain-input">{current ? t("panel.tools.dom.rename") : t("panel.tools.dom.choose")}</label>
          <div className="flex min-w-0 flex-col gap-2 sm:flex-row">
            <div className="flex min-w-0 flex-1 items-center overflow-hidden rounded-xl border border-border-subtle bg-bg-canvas focus-within:border-accent-primary/60" dir="ltr">
              <input
                id="domain-input"
                className="min-w-0 flex-1 bg-transparent px-3 py-2 font-mono text-sm outline-none"
                value={draft}
                maxLength={SUBDOMAIN_MAX}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="myserver"
                onChange={(e) => setDraft(normalizeSubdomainInput(e.target.value))}
                data-testid="domain-input"
              />
              <span className="max-w-[45%] shrink-0 truncate pe-3 font-mono text-sm text-text-secondary">.{domainSuffix}</span>
            </div>
            <button className="btn-primary sm:shrink-0" disabled={!canSave} data-testid="domain-save">{pending ? t("panel.tools.dom.saving") : t("panel.tools.dom.save")}</button>
          </div>
          <div className="min-h-5 text-xs" data-testid="domain-status" data-state={check.state} aria-live="polite">
            {check.state === "idle" && <span className="text-text-secondary">{t("panel.tools.dom.rules", { min: SUBDOMAIN_MIN, max: SUBDOMAIN_MAX })}</span>}
            {check.state === "checking" && <span className="inline-flex items-center gap-1 text-text-secondary"><Loader2 className="h-3 w-3 animate-spin" /> {t("panel.tools.dom.checking")}</span>}
            {check.state === "same" && <span className="text-text-secondary">{t("panel.tools.dom.same")}</span>}
            {check.state === "ok" && <span className="inline-flex items-center gap-1 font-semibold text-accent-fg"><CheckCircle2 className="h-3.5 w-3.5" /> {t("panel.tools.dom.available", { name: iso(`${draft}.${domainSuffix}`) })}</span>}
            {check.state === "bad" && <span className="inline-flex items-start gap-1 font-semibold text-status-offline"><XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> <span className="min-w-0 break-words">{check.reason ? localizeMessage(lang, check.reason) : t("panel.tools.dom.notAvailable")}</span></span>}
          </div>
        </form>
      ) : (
        <p className="text-xs text-text-secondary">{t("panel.tools.dom.ownerOnly")}</p>
      )}
    </div>
  );
}
