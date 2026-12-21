"use client";

import { Gamepad2, Monitor, Smartphone } from "lucide-react";
import { Modal, CopyButton } from "@/components/ui/primitives";
import type { CtrlServer } from "../server/types";
import { ConnectAddresses } from "./connect-card";
import type { ToolId } from "./tools";

/** Beginner-friendly connection steps for Java and Bedrock players. */
export function HowToJoin({ open, onClose, server, domainSuffix, onTool }: { open: boolean; onClose: () => void; server: CtrlServer; domainSuffix: string; onTool?: (id: ToolId) => void }) {
  const numeric = server.numericIp && server.port ? `${server.numericIp}:${server.port}` : null;
  const dnsLive = server.subdomain && server.dnsStatus === "ACTIVE";
  const javaAddress = dnsLive ? `${server.subdomain}.${domainSuffix}` : numeric;
  const bedrockPort = server.edition === "BEDROCK" ? (server.bedrockPort ?? server.port) : server.bedrockEnabled ? (server.bedrockPort ?? server.port) : null;
  return (
    <Modal open={open} onClose={onClose} title="How to join your server" wide>
      <div className="space-y-5 text-sm text-zinc-300">
        <section className="rounded-2xl border border-line bg-black/20 shadow-[inset_0_1px_0_var(--glass-highlight)] p-4" data-testid="how-to-join-addresses">
          <h3 className="mb-2 font-semibold text-white">Your server address</h3>
          <ConnectAddresses server={server} domainSuffix={domainSuffix} withTest />
        </section>
        {server.edition === "JAVA" && (
          <section className="card-2 p-4">
            <h3 className="mb-2 flex items-center gap-2 font-semibold text-white"><Monitor className="h-4 w-4 text-ice" /> Minecraft Java Edition (PC / Mac)</h3>
            <ol className="list-decimal space-y-1.5 pl-5">
              <li>Open Minecraft <b>{server.version}</b> and click <b>Multiplayer</b>.</li>
              <li>Click <b>Add Server</b> and paste this into <b>Server Address</b>:{" "}{javaAddress ? <CopyButton value={javaAddress} /> : <span className="text-amber-300">address appears once the server is installed</span>}</li>
              <li>Click <b>Done</b>, then double-click your server to join.</li>
            </ol>
            {dnsLive && numeric && <p className="mt-2 text-xs text-zinc-400">If the name doesn&apos;t work yet (new DNS can take a minute), use the numeric address: <CopyButton value={numeric} /></p>}
            {server.subdomain && !dnsLive && <p className="mt-2 text-xs text-amber-300">Your subdomain {server.subdomain}.{domainSuffix} is being set up, use the numeric address meanwhile.</p>}
          </section>
        )}
        {bedrockPort && server.numericIp ? (
          <section className="card-2 p-4">
            <h3 className="mb-2 flex items-center gap-2 font-semibold text-white"><Smartphone className="h-4 w-4 text-ice" /> Bedrock (phones, tablets, Xbox, PlayStation, Switch, Windows)</h3>
            <ol className="list-decimal space-y-1.5 pl-5">
              <li>Open Minecraft and tap <b>Play</b> → <b>Servers</b> → <b>Add Server</b>.</li>
              <li>Server address: <CopyButton value={server.numericIp} /></li>
              <li>Port: <CopyButton value={String(bedrockPort)} /></li>
              <li>Tap <b>Save</b>, then join.</li>
            </ol>
            <p className="mt-2 text-xs text-zinc-400">Consoles may need a “server joiner” app, search “BedrockTogether” or “MC Server Connector”.</p>
          </section>
        ) : (
          server.edition === "JAVA" && (
            <div className="card-2 flex flex-col gap-2 p-3 text-sm sm:flex-row sm:items-center sm:justify-between" data-testid="how-to-join-bedrock-hint">
              <div className="flex items-start gap-2">
                <Gamepad2 className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
                <div>
                  <div className="font-semibold text-white">Phone and console friends?</div>
                  <div className="text-xs text-zinc-400">Turn on Bedrock so they can join too.</div>
                </div>
              </div>
              {onTool ? (
                <button type="button" className="btn-ghost btn-sm min-h-11 self-start whitespace-nowrap sm:min-h-0 sm:self-auto" onClick={() => onTool("bedrock")} data-testid="how-to-join-open-bedrock">
                  Open Enable Bedrock / PE
                </button>
              ) : (
                <span className="text-xs text-zinc-400">Find <b>Enable Bedrock / PE</b> in the left menu.</span>
              )}
            </div>
          )
        )}
        <p className="text-xs text-zinc-500">Tip: press <b>Start</b> first, the server needs to be running before anyone can join.</p>
      </div>
    </Modal>
  );
}
