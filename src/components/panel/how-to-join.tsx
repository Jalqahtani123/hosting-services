"use client";

import { Gamepad2, Monitor, Smartphone } from "lucide-react";
import { Modal, CopyButton } from "@/components/ui/primitives";
import type { CtrlServer } from "../server/types";
import { ConnectAddresses } from "./connect-card";

/** Beginner-friendly connection steps for Java and Bedrock players. */
export function HowToJoin({ open, onClose, server, domainSuffix }: { open: boolean; onClose: () => void; server: CtrlServer; domainSuffix: string }) {
  const numeric = server.numericIp && server.port ? `${server.numericIp}:${server.port}` : null;
  const dnsLive = server.subdomain && server.dnsStatus === "ACTIVE";
  const javaAddress = dnsLive ? `${server.subdomain}.${domainSuffix}` : numeric;
  const bedrockPort = server.edition === "BEDROCK" ? (server.bedrockPort ?? server.port) : server.bedrockEnabled ? (server.bedrockPort ?? server.port) : null;
  return (
    <Modal open={open} onClose={onClose} title="How to join your server" wide>
      <div className="space-y-5 text-sm text-slate-300">
        <section className="rounded-2xl border border-white/10 bg-black/20 p-4" data-testid="how-to-join-addresses">
          <h3 className="mb-2 font-bold text-white">Your server address</h3>
          <ConnectAddresses server={server} domainSuffix={domainSuffix} withTest />
        </section>
        {server.edition === "JAVA" && (
          <section className="rounded-2xl border border-indigo-400/20 bg-indigo-500/5 p-4">
            <h3 className="mb-2 flex items-center gap-2 font-bold text-white"><Monitor className="h-4 w-4 text-indigo-300" /> Minecraft Java Edition (PC / Mac)</h3>
            <ol className="list-decimal space-y-1.5 pl-5">
              <li>Open Minecraft <b>{server.version}</b> and click <b>Multiplayer</b>.</li>
              <li>Click <b>Add Server</b> and paste this into <b>Server Address</b>:{" "}{javaAddress ? <CopyButton value={javaAddress} /> : <span className="text-amber-300">address appears once the server is installed</span>}</li>
              <li>Click <b>Done</b>, then double-click your server to join.</li>
            </ol>
            {dnsLive && numeric && <p className="mt-2 text-xs text-slate-400">If the name doesn&apos;t work yet (new DNS can take a minute), use the numeric address: <CopyButton value={numeric} /></p>}
            {server.subdomain && !dnsLive && <p className="mt-2 text-xs text-amber-300">Your subdomain {server.subdomain}.{domainSuffix} is being set up — use the numeric address meanwhile.</p>}
          </section>
        )}
        {bedrockPort && server.numericIp ? (
          <section className="rounded-2xl border border-emerald-400/20 bg-emerald-500/5 p-4">
            <h3 className="mb-2 flex items-center gap-2 font-bold text-white"><Smartphone className="h-4 w-4 text-emerald-300" /> Bedrock (phones, tablets, Xbox, PlayStation, Switch, Windows)</h3>
            <ol className="list-decimal space-y-1.5 pl-5">
              <li>Open Minecraft and tap <b>Play</b> → <b>Servers</b> → <b>Add Server</b>.</li>
              <li>Server address: <CopyButton value={server.numericIp} /></li>
              <li>Port: <CopyButton value={String(bedrockPort)} /></li>
              <li>Tap <b>Save</b>, then join.</li>
            </ol>
            <p className="mt-2 text-xs text-slate-400">Consoles may need a “server joiner” app — search “BedrockTogether” or “MC Server Connector”.</p>
          </section>
        ) : (
          server.edition === "JAVA" && (
            <p className="flex items-center gap-2 rounded-xl border border-white/10 p-3 text-xs text-slate-400">
              <Gamepad2 className="h-4 w-4" /> Want phone & console friends to join? Turn on <b>Enable Bedrock / PE</b> in the left menu.
            </p>
          )
        )}
        <p className="text-xs text-slate-500">Tip: press <b>Start</b> first — the server needs to be running before anyone can join.</p>
      </div>
    </Modal>
  );
}
