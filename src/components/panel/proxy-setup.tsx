"use client";

import { useState } from "react";
import { Eye, EyeOff, Network, ShieldAlert } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { revealForwardingSecret } from "@/actions/proxy";
import { bungeeBackendSteps, velocityBackendSteps } from "@/lib/proxy-config";
import { useT } from "@/components/i18n-provider";
import type { CtrlServer } from "../server/types";
import { PanelCard, ToolHeader } from "./tool-header";

export function ProxySetupTool({ server, isOwner }: { server: CtrlServer; isOwner: boolean }) {
  const { t, rich } = useT();
  const { run, pending } = useAction();
  const [secret, setSecret] = useState<string | null>(null);
  const velocity = server.software === "VELOCITY";
  const steps = velocity ? velocityBackendSteps() : bungeeBackendSteps();
  const file = velocity ? "velocity.toml" : "config.yml";

  async function toggle() {
    if (secret) return setSecret(null);
    const res = await run(() => revealForwardingSecret(server.id), { silent: true, refresh: false });
    if (res.ok && res.data) setSecret(res.data);
  }

  return (
    <div>
      <ToolHeader icon={<Network className="h-5 w-5" />} title={t("panel.tool.proxy")}>
        {rich("panel.tools.proxy.sub", { file })}
      </ToolHeader>
      <PanelCard className="space-y-5">
        <div className="flex gap-3 rounded-xl border border-status-pending/30 bg-status-pending/10 p-3 text-sm text-status-pending" data-testid="proxy-backend-warning">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <p>{t("panel.tools.proxy.warn")} {t("panel.tools.proxy.net")}</p>
        </div>
        <div>
          <h3 className="mb-2 text-sm font-semibold text-text-primary">{t("panel.tools.proxy.connect")}</h3>
          <ol className="list-decimal space-y-1.5 ps-5 text-sm text-text-secondary">
            {steps.map((s, i) => <li key={s}>{t(`panel.tools.proxy.${velocity ? "v" : "b"}${i + 1}`)}</li>)}
          </ol>
        </div>
        {velocity && (
          <div>
            <h3 className="mb-1 text-sm font-semibold text-text-primary">{t("panel.tools.proxy.secretTitle")}</h3>
            <p className="mb-2 text-xs text-text-secondary">{t("panel.tools.proxy.secretNote")}</p>
            {isOwner ? (
              <div className="flex flex-wrap items-center gap-2">
                <code className="num min-h-9 flex-1 break-all rounded-lg border border-border-subtle bg-bg-inset px-3 py-2 text-sm text-text-primary" data-testid="forwarding-secret" dir="ltr">
                  {secret ?? "••••••••••••••••••••••••"}
                </code>
                <button className="btn-ghost" onClick={toggle} disabled={pending} data-testid="reveal-secret">
                  {secret ? <><EyeOff className="h-4 w-4" /> {t("panel.tools.proxy.hide")}</> : <><Eye className="h-4 w-4" /> {t("panel.tools.proxy.reveal")}</>}
                </button>
              </div>
            ) : (
              <p className="text-sm text-text-secondary">{t("panel.tools.proxy.ownerOnly")}</p>
            )}
          </div>
        )}
      </PanelCard>
    </div>
  );
}
