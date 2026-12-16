"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Clock, Coffee, HelpCircle, Play, RotateCw, Skull, Square, Users } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { CopyButton } from "@/components/ui/primitives";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { HelpTip } from "@/components/ui/help-tip";
import { ServerBadges } from "@/components/ui/badges";
import { serverPower } from "@/actions/server";
import { setJavaVersion } from "@/actions/tools";
import { JAVA_VERSIONS, recommendedJava } from "@/lib/java";
import type { PowerAction, Telemetry } from "@/lib/provisioner/types";
import { cn } from "@/lib/utils";
import type { CtrlServer } from "../server/types";
import { useImageOk } from "./use-image-ok";
import { DnsBadge } from "./dns-badge";
import { HowToJoin } from "./how-to-join";
import { connectAddresses } from "@/lib/connect-address";
import { HeaderSparklines } from "./header-sparklines";

const STATUS_STYLE: Record<string, string> = {
  RUNNING: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  STARTING: "border-sky-500/40 bg-sky-500/10 text-sky-300",
  STOPPING: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  INSTALLING: "border-violet-500/40 bg-violet-500/10 text-violet-300",
  CRASHED: "border-red-500/40 bg-red-500/10 text-red-300",
  SUSPENDED: "border-orange-500/40 bg-orange-500/10 text-orange-300",
};
const STATUS_LABEL: Record<string, string> = { RUNNING: "Running", STARTING: "Starting…", STOPPING: "Stopping…", STOPPED: "Offline", INSTALLING: "Installing…", CRASHED: "Crashed", SUSPENDED: "Suspended" };

function fmtUptime(s: number) {
  if (s <= 0) return "-";
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h ${m}m` : h ? `${h}h ${m}m` : `${m}m ${s % 60}s`;
}

export function PanelHeader({
  server,
  status,
  latest,
  history,
  iconUrl,
  domainSuffix,
  canPower,
  canKill,
  canSettings,
  isStaff,
  isOwner,
  welcome,
}: {
  server: CtrlServer;
  status: string;
  latest: Telemetry | null;
  history: Telemetry[];
  iconUrl: string;
  domainSuffix: string;
  canPower: boolean;
  canKill: boolean;
  canSettings: boolean;
  isStaff: boolean;
  isOwner: boolean;
  welcome: boolean;
}) {
  const router = useRouter();
  const [joinOpen, setJoinOpen] = useState(false);
  // Auto-open the join guide once per server after checkout (?welcome=1), never again on reloads.
  useEffect(() => {
    if (!welcome) return;
    const key = `welcomed:${server.id}`;
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, "1");
    } catch {
      /* private mode */
    }
    setJoinOpen(true);
  }, [welcome, server.id]);
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const [now, setNow] = useState<number | null>(null);
  const icon = useImageOk(iconUrl);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const uptime = latest && latest.uptimeSec > 0 && now ? latest.uptimeSec + Math.max(0, Math.floor((now - latest.at) / 1000)) : 0;
  const running = status === "RUNNING" || status === "STARTING";
  const locked = status === "SUSPENDED" || status === "INSTALLING";
  const conn = connectAddresses(server, domainSuffix);
  const go = (a: PowerAction) => run(() => serverPower(server.id, a));
  const auto = recommendedJava(server.version, server.software);
  const canJava = canSettings && (server.provisioner === "DOCKER" || server.provisioner === "MOCK");

  return (
    <div data-testid="panel-header" className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-indigo-400/10 bg-[#0b0d1d]/80 px-3 py-4 backdrop-blur sm:px-4 lg:px-6">
      <div className="flex min-w-0 items-center gap-3">
        {icon.ok ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img ref={icon.ref} src={iconUrl} alt="" className="h-14 w-14 rounded-xl bg-black/40 [image-rendering:pixelated]" onError={icon.onError} />
        ) : (
          <span className="flex h-14 w-14 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-2xl font-black text-white">{server.name.charAt(0).toUpperCase()}</span>
        )}
        <div>
          <h1 className="break-words text-xl font-black text-white">{server.name}</h1>
          <ServerBadges className="mt-0.5" source={{ billingState: server.billingState, status: server.status, dnsStatus: server.dnsStatus, subdomain: server.subdomain, port: server.port, provisioner: server.provisioner, isOwner, isStaffViewer: isStaff }} />
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
            Node: {server.nodeName ?? (server.provisioner === "CRAFTY" ? "Crafty" : server.provisioner === "MANAGED" ? "Hosting node" : "External")}
            <DnsBadge server={server} isStaff={isStaff} />
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {conn.domain && (
          <div className="min-w-0 rounded-xl border border-white/10 bg-black/20 px-3 py-1.5" data-testid="header-domain">
            <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Domain</div>
            <CopyButton value={conn.domain} />
          </div>
        )}
        {conn.numeric && (
          <div className="min-w-0 rounded-xl border border-white/10 bg-black/20 px-3 py-1.5" data-testid="header-ip-port">
            <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500">IP : port</div>
            {conn.masked ? <span className="font-mono text-xs text-slate-300">{conn.numeric}</span> : <CopyButton value={conn.numeric} />}
          </div>
        )}
        <div className="rounded-xl border border-white/10 bg-black/20 px-3 py-1.5">
          <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Uptime</div>
          <div className="flex items-center gap-1.5 font-mono text-sm font-semibold text-white">
            <Clock className="h-3.5 w-3.5 text-slate-500" /> {running ? fmtUptime(uptime) : "-"}
          </div>
        </div>
        <div className="rounded-xl border border-white/10 bg-black/20 px-3 py-1.5" data-testid="header-players">
          <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Players</div>
          <div className="flex items-center gap-1.5 font-mono text-sm font-semibold tabular-nums text-white">
            <Users className="h-3.5 w-3.5 text-slate-500" /> {running && latest ? `${latest.players}${latest.maxPlayers ? ` / ${latest.maxPlayers}` : ""}` : "-"}
          </div>
        </div>
        <div className="rounded-xl border border-white/10 bg-black/20 px-3 py-1.5">
          <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Status</div>
          <span className={cn("badge border", STATUS_STYLE[status] ?? "border-slate-500/30 bg-slate-500/10 text-slate-300")}>
            <span className={cn("h-2 w-2 rounded-full bg-current", (status === "RUNNING" || status === "STARTING") && "animate-pulse")} />
            {STATUS_LABEL[status] ?? status}
          </span>
        </div>
      </div>
      <HeaderSparklines history={history} running={running} />
      <div className="flex w-full flex-wrap items-center gap-2 sm:ml-auto sm:w-auto">
        <button className="btn-ghost btn-sm max-sm:min-h-11 max-sm:w-full max-sm:justify-center" onClick={() => setJoinOpen(true)} title="Step-by-step: how players connect">
          <HelpCircle className="h-3.5 w-3.5" /> How to join
        </button>
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:gap-1.5">
          <button className="btn btn-sm bg-emerald-500 max-sm:min-h-11 max-sm:justify-center text-zinc-950 hover:bg-emerald-400" disabled={!canPower || pending || locked || running} onClick={() => go("start")} title="Turn the server on">
            <Play className="h-3.5 w-3.5" /> Start
          </button>
          <button className="btn btn-sm bg-indigo-500 max-sm:min-h-11 max-sm:justify-center text-white hover:bg-indigo-400" disabled={!canPower || pending || locked || !running} onClick={() => go("restart")} title="Save and restart, applies new settings">
            <RotateCw className="h-3.5 w-3.5" /> Restart
          </button>
          <button className="btn-ghost btn-sm max-sm:min-h-11 max-sm:justify-center" disabled={!canPower || pending || locked || status === "STOPPED"} onClick={() => go("stop")} title="Save the world and turn off">
            <Square className="h-3.5 w-3.5" /> Stop
          </button>
          <button
            className="btn btn-sm bg-red-500/90 max-sm:min-h-11 max-sm:justify-center text-white hover:bg-red-500"
            disabled={!canKill || pending || status === "STOPPED" || status === "INSTALLING"}
            onClick={async () => (await confirm({ title: "Kill the server instantly?", body: "Use this only if Stop doesn't work, unsaved progress may be lost.", confirmLabel: "Kill server" })) && go("kill")}
            title="Force off without saving (last resort)"
          >
            <Skull className="h-3.5 w-3.5" /> Kill
          </button>
        </div>
        <div className="flex w-full items-center gap-2 rounded-xl border border-white/10 bg-black/20 px-3 py-1.5 sm:w-auto" title="The Java version this server runs on. Automatic is right for most servers.">
          <Coffee className="h-4 w-4 text-indigo-300" />
          <span>
            <span className="flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider text-slate-500">Java Runtime <HelpTip label="What is the Java runtime?">Java is the engine that runs Minecraft. “Automatic” picks the right one for your Minecraft version (for example Java 21 for 1.21). Only change it if a plugin or mod tells you it needs a specific version, then restart the server.</HelpTip></span>
            <select
              className="max-w-full bg-transparent py-1 text-sm font-semibold text-white outline-none disabled:opacity-60"
              value={server.javaVersion ?? "auto"}
              disabled={!canJava || pending}
              onChange={(e) => run(() => setJavaVersion(server.id, e.target.value === "auto" ? null : Number(e.target.value)))}
              aria-label="Java runtime"
            >
              <option value="auto" className="bg-[#121530]">Automatic (Java {auto})</option>
              {JAVA_VERSIONS.map((v) => (
                <option key={v} value={v} className="bg-[#121530]">Java {v}</option>
              ))}
            </select>
          </span>
        </div>
      </div>
      <HowToJoin
        open={joinOpen}
        onClose={() => {
          setJoinOpen(false);
          // drop ?welcome=1 from the address bar
          if (welcome) {
            const url = new URL(window.location.href);
            url.searchParams.delete("welcome");
            router.replace(url.pathname + url.search, { scroll: false });
          }
        }}
        server={server}
        domainSuffix={domainSuffix}
      />
    </div>
  );
}
