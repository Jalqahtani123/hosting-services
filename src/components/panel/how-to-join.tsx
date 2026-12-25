"use client";

import { Gamepad2, Monitor, Smartphone } from "lucide-react";
import { Modal, CopyButton } from "@/components/ui/primitives";
import type { CtrlServer } from "../server/types";
import { ConnectAddresses } from "./connect-card";
import type { ToolId } from "./tools";
import { useT } from "@/components/i18n-provider";

/** Beginner-friendly connection steps for Java and Bedrock players. */
export function HowToJoin({ open, onClose, server, domainSuffix, onTool }: { open: boolean; onClose: () => void; server: CtrlServer; domainSuffix: string; onTool?: (id: ToolId) => void }) {
  const { t, rich } = useT();
  const numeric = server.numericIp && server.port ? `${server.numericIp}:${server.port}` : null;
  const dnsLive = server.subdomain && server.dnsStatus === "ACTIVE";
  const javaAddress = dnsLive ? `${server.subdomain}.${domainSuffix}` : numeric;
  const bedrockPort = server.edition === "BEDROCK" ? (server.bedrockPort ?? server.port) : server.bedrockEnabled ? (server.bedrockPort ?? server.port) : null;
  return (
    <Modal open={open} onClose={onClose} title={t("panel.join.title")} wide>
      <div className="space-y-5 text-sm text-text-secondary">
        <section className="rounded-2xl border border-border-subtle bg-bg-inset shadow-[inset_0_1px_0_var(--glass-highlight)] p-4" data-testid="how-to-join-addresses">
          <h3 className="mb-2 font-semibold text-text-primary">{t("panel.join.address")}</h3>
          <ConnectAddresses server={server} domainSuffix={domainSuffix} withTest />
        </section>
        {server.edition === "JAVA" && (
          <section className="card-2 p-4">
            <h3 className="mb-2 flex items-center gap-2 font-semibold text-text-primary"><Monitor className="h-4 w-4 text-accent-fg" /> {t("panel.join.java")}</h3>
            <ol className="list-decimal space-y-1.5 ps-5">
              <li>{rich("panel.join.j1", { version: server.version })}</li>
              <li>{rich("panel.join.j2")}{" "}{javaAddress ? <CopyButton className="font-mono" value={javaAddress} /> : <span className="text-status-pending">{t("panel.join.pending")}</span>}</li>
              <li>{rich("panel.join.j3")}</li>
            </ol>
            {dnsLive && numeric && <p className="mt-2 text-xs text-text-secondary">{t("panel.join.dnsHint")} <CopyButton className="font-mono" value={numeric} /></p>}
            {server.subdomain && !dnsLive && <p className="mt-2 text-xs text-status-pending">{t("panel.join.subdomainPre")} <bdi dir="ltr">{server.subdomain}.{domainSuffix}</bdi> {t("panel.join.subdomainPost")}</p>}
          </section>
        )}
        {bedrockPort && server.numericIp ? (
          <section className="card-2 p-4">
            <h3 className="mb-2 flex items-center gap-2 font-semibold text-text-primary"><Smartphone className="h-4 w-4 text-accent-fg" /> {t("panel.join.bedrock")}</h3>
            <ol className="list-decimal space-y-1.5 ps-5">
              <li>{rich("panel.join.b1")}</li>
              <li>{t("panel.join.b2")} <CopyButton className="font-mono" value={server.numericIp} /></li>
              <li>{t("panel.join.b3")} <CopyButton className="font-mono" value={String(bedrockPort)} /></li>
              <li>{rich("panel.join.b4")}</li>
            </ol>
            <p className="mt-2 text-xs text-text-secondary">{t("panel.join.consoles")}</p>
          </section>
        ) : (
          server.edition === "JAVA" && (
            <div className="card-2 flex flex-col gap-2 p-3 text-sm sm:flex-row sm:items-center sm:justify-between" data-testid="how-to-join-bedrock-hint">
              <div className="flex items-start gap-2">
                <Gamepad2 className="mt-0.5 h-4 w-4 shrink-0 text-text-secondary" />
                <div>
                  <div className="font-semibold text-text-primary">{t("panel.join.friends")}</div>
                  <div className="text-xs text-text-secondary">{t("panel.join.friendsSub")}</div>
                </div>
              </div>
              {onTool ? (
                <button type="button" className="btn-ghost btn-sm min-h-11 self-start whitespace-nowrap sm:min-h-0 sm:self-auto" onClick={() => onTool("bedrock")} data-testid="how-to-join-open-bedrock">
                  {t("panel.join.openBedrock")}
                </button>
              ) : (
                <span className="text-xs text-text-secondary">{rich("panel.join.findBedrock")}</span>
              )}
            </div>
          )
        )}
        <p className="text-xs text-text-secondary">{rich("panel.join.tip")}</p>
      </div>
    </Modal>
  );
}
