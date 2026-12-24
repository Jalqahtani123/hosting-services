"use client";

import { useState } from "react";
import { Eye, EyeOff, Network, ShieldAlert } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { revealForwardingSecret } from "@/actions/proxy";
import { PROXY_BACKEND_WARNING, PROXY_NETWORK_NOTE, PROXY_SECRET_NOTE, bungeeBackendSteps, velocityBackendSteps } from "@/lib/proxy-config";
import type { CtrlServer } from "../server/types";
import { PanelCard, ToolHeader } from "./tool-header";

export function ProxySetupTool({ server, isOwner }: { server: CtrlServer; isOwner: boolean }) {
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
      <ToolHeader icon={<Network className="h-5 w-5" />} title="Proxy Setup">
        A proxy sends players to your other (backend) servers. It does not run a world players can play on. Add your backend servers in <b>{file}</b> from the Files tab.
      </ToolHeader>
      <PanelCard className="space-y-5">
        <div className="flex gap-3 rounded-xl border border-status-pending/30 bg-status-pending/10 p-3 text-sm text-status-pending" data-testid="proxy-backend-warning">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <p>{PROXY_BACKEND_WARNING} {PROXY_NETWORK_NOTE}</p>
        </div>
        <div>
          <h3 className="mb-2 text-sm font-semibold text-text-primary">Connect a backend server</h3>
          <ol className="list-decimal space-y-1.5 ps-5 text-sm text-text-secondary">
            {steps.map((s) => <li key={s}>{s}</li>)}
          </ol>
        </div>
        {velocity && (
          <div>
            <h3 className="mb-1 text-sm font-semibold text-text-primary">Forwarding secret</h3>
            <p className="mb-2 text-xs text-text-secondary">Generated for you when the proxy was installed. Paste it into each backend&apos;s Velocity forwarding setting. Treat it like a password. {PROXY_SECRET_NOTE}</p>
            {isOwner ? (
              <div className="flex flex-wrap items-center gap-2">
                <code className="num min-h-9 flex-1 break-all rounded-lg border border-border-subtle bg-bg-inset px-3 py-2 text-sm text-text-primary" data-testid="forwarding-secret" dir="ltr">
                  {secret ?? "••••••••••••••••••••••••"}
                </code>
                <button className="btn-ghost" onClick={toggle} disabled={pending} data-testid="reveal-secret">
                  {secret ? <><EyeOff className="h-4 w-4" /> Hide</> : <><Eye className="h-4 w-4" /> Reveal</>}
                </button>
              </div>
            ) : (
              <p className="text-sm text-text-secondary">Only the server owner can view the secret.</p>
            )}
          </div>
        )}
      </PanelCard>
    </div>
  );
}
