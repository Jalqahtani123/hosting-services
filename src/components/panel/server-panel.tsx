"use client";

import { Suspense, useCallback, useEffect, useMemo, useOptimistic, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle } from "lucide-react";
import { FileManager } from "../server/file-manager";
import { PropertiesEditor } from "../server/properties-editor";
import { BackupsPanel } from "../server/backups-panel";
import { ScheduleBuilder } from "./schedule-builder";
import { LagProfilerTool } from "./lag-profiler";
import { ActivityFeedTool } from "./activity-feed";
import { SubUsersPanel } from "../server/subusers-panel";
import { BillingPanel } from "../server/billing-panel";
import { PlanCard } from "../server/plan-card";
import { useTelemetry } from "../server/hooks";
import type { CtrlProps } from "../server/types";
import { TOOLS, TOOL_IDS, toolLock, toolsFor, type ToolId } from "./tools";
import { LeftRail } from "./left-rail";
import { ToolTabs } from "./tool-tabs";
import { PanelHeader } from "./header";
import { CommandPalette } from "./command-palette";
import { GraceBanner } from "./grace-banner";
import { isProxy } from "@/lib/minecraft";
import { ConsolePro } from "./console-pro";
import { LiveResources } from "./resources";
import { ResourceGraphs } from "./resource-graphs";
import { LagWarning } from "./lag-warning";
import { VersionsTool } from "./versions";
import { ProxySetupTool } from "./proxy-setup";
import { JavaRuntimeTool } from "./java-runtime";
import { WorldManagerTool } from "./world-manager";
import { MotdStudioTool } from "./motd-studio";
import { PlayerManagerTool } from "./player-manager";
import { ServerIconTool } from "./server-icon";
import { PluginsTool } from "./plugins";
import { ResourcePackTool } from "./resource-pack";
import { BedrockTool } from "./bedrock";
import { ToolHeader } from "./tool-header";
import { TOOL_ICONS } from "./icons";
import { FilesExtras } from "./files-extras";
import { MinecraftToolsTool } from "./mc-tools";
import { ServerCrumbs } from "./server-crumbs";
import { GlobalChrome } from "../global-chrome";
import { useFocusTrap } from "../ui/primitives";
import { AppScopeProvider } from "../ui/app-scope";
import { SkipLink } from "../skip-link";
import { useT } from "@/components/i18n-provider";

type Props = CtrlProps & { backHref: string; backLabel: string };

function Panel(props: Props) {
  const { server, perms } = props;
  const { t, lang, dir } = useT();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [railOpen, setRailOpen] = useState(false);
  const railBox = useRef<HTMLDivElement>(null);
  // Mobile menu: Escape closes, focus moves in, Tab is trapped and focus returns to the menu button on close.
  useFocusTrap(railOpen, railBox, () => setRailOpen(false));
  const [iconVersion, setIconVersion] = useState(0);
  const [filesKey, setFilesKey] = useState(0);

  const telemetryOn = server.provisioner !== "EXTERNAL" && server.status !== "INSTALLING";
  const { history, latest, error } = useTelemetry(telemetryOn ? server.id : null);
  const status = server.status === "SUSPENDED" ? "SUSPENDED" : latest?.status ?? server.status;
  const live = { ...server, status };

  const lagLimits = useMemo(() => ({ cpuCores: server.cpuCores, ramMb: server.ramGb * 1024, diskMb: server.storageGb * 1024 }), [server.cpuCores, server.ramGb, server.storageGb]);
  const tools = useMemo(() => toolsFor(server.software), [server.software]);
  const locks = useMemo(() => Object.fromEntries(TOOLS.map((t) => [t.id, toolLock(t.id, live, perms)])) as Record<ToolId, string | null>, [live, perms]);
  const requested = params.get("tool") as ToolId | null;
  const fallback = TOOLS.find((t) => !locks[t.id])?.id ?? "billing";
  const urlTool: ToolId = requested && TOOL_IDS.includes(requested) && !locks[requested] ? requested : locks.console ? fallback : "console";
  // The tab responds instantly (optimistic); the URL commits in a transition, which drives the slim loading bar.
  const [navPending, startNav] = useTransition();
  const [tool, setOptimisticTool] = useOptimistic(urlTool);
  // Direction of the content transition comes from the tab order; the first paint never animates.
  const [paneNav, setPaneNav] = useState<{ tool: ToolId; dir: -1 | 0 | 1 }>({ tool, dir: 0 });
  if (paneNav.tool !== tool) {
    const from = TOOLS.findIndex((t) => t.id === paneNav.tool);
    const to = TOOLS.findIndex((t) => t.id === tool);
    setPaneNav({ tool, dir: to >= from ? 1 : -1 });
  }

  const pick = useCallback(
    (id: ToolId) => {
      const sp = new URLSearchParams(params.toString());
      sp.set("tool", id);
      startNav(() => {
        setOptimisticTool(id);
        router.replace(`${pathname}?${sp.toString()}`, { scroll: false });
      });
      setRailOpen(false);
    },
    [params, pathname, router, setOptimisticTool],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setRailOpen(false);
        setPaletteOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const iconUrl = `/api/servers/${server.id}/icon?v=${iconVersion}`;
  const def = TOOLS.find((t) => t.id === tool)!;
  const Icon = TOOL_ICONS[def.icon];

  const rail = (onClose?: () => void) => (
    <LeftRail
      serverId={server.id}
      serverName={server.name}
      status={status}
      iconUrl={iconUrl}
      servers={props.servers}
      tool={tool}
      locks={locks}
      onPick={pick}
      onSearch={() => {
        setRailOpen(false);
        setPaletteOpen(true);
      }}
      backHref={props.backHref}
      backLabel={props.backLabel}
      onClose={onClose}
      tools={tools}
    />
  );

  return (
    <AppScopeProvider>
    <div className="min-h-screen bg-bg-canvas text-text-primary" data-app="" dir={dir} lang={lang} data-lang={lang}>
      <SkipLink label={t("nav.skip")} />
      <div className="flex">
        <div className="sticky top-0 hidden h-screen shrink-0 lg:block">{rail()}</div>
        {railOpen && (
          <div ref={railBox} role="dialog" aria-modal="true" aria-label={t("panel.menu")} className="fixed inset-0 z-50 flex lg:hidden">
            <div className="rail-in h-full">{rail(() => setRailOpen(false))}</div>
            <div className="fade-in flex-1 bg-bg-canvas/80" onClick={() => setRailOpen(false)} />
          </div>
        )}
        <div className="relative min-w-0 flex-1">
          <div className="route-bar fixed inset-x-0 top-0 z-40 h-0.5 lg:absolute lg:z-40 overflow-hidden" data-active={navPending} data-testid="route-bar" role="progressbar" aria-hidden={!navPending} aria-label={t("panel.loading")}><i /></div>
          <ServerCrumbs serverId={server.id} serverName={server.name} tool={tool} servers={props.servers} backHref={props.backHref} />
          <PanelHeader
            server={server}
            status={status}
            latest={latest}
            history={history}
            iconUrl={iconUrl}
            domainSuffix={props.domainSuffix}
            canPower={perms.power && !locks.console}
            canKill={perms.kill && !locks.console}
            canSettings={perms.settings}
            isStaff={perms.staff}
            isOwner={perms.owner}
            welcome={params.get("welcome") === "1"}
            onMenu={() => setRailOpen(true)}
            onSearch={() => {
              setRailOpen(false);
              setPaletteOpen(true);
            }}
            onTool={locks.bedrock ? undefined : pick}
          />
          <ToolTabs tool={tool} locks={locks} onPick={pick} tools={tools} />
          <div className="space-y-4 p-3 sm:p-4 lg:p-6">
            {server.billingState === "GRACE_PERIOD" && server.graceEndsAt && (
              <GraceBanner
                serverId={server.id}
                graceEndsAt={server.graceEndsAt}
                monthlyPrice={server.monthlyPrice}
                currency={props.currency}
                walletBalance={props.walletBalance}
                isOwner={perms.owner}
                canBilling={perms.billing}
                holdTicketId={props.holdTicketId}
                onOpenBackups={() => pick("backups")}
              />
            )}
            {server.status === "SUSPENDED" && server.billingState !== "GRACE_PERIOD" && (
              <p className="flex items-center gap-2 rounded-xl border border-status-pending/30 bg-status-pending/10 px-4 py-3 text-sm text-status-pending">
                <AlertTriangle className="h-4 w-4" /> {t("panel.suspended")}{server.suspendedReason ? <>: <bdi>{server.suspendedReason}</bdi></> : ""}. {t("panel.contactSupport")}
              </p>
            )}
            {tool !== "profiler" && (
              <LagWarning key={server.id} serverId={server.id} history={history} limits={lagLimits} onProfiler={locks.profiler ? undefined : () => pick("profiler")} />
            )}
            {server.startupDirty && status !== "SUSPENDED" && status !== "STOPPED" && (
              <p className="rounded-xl border border-status-pending/30 bg-status-pending/10 px-4 py-2 text-sm text-status-pending">{t("panel.dirty")}</p>
            )}
            {error && tool === "console" && <p className="rounded-xl bg-status-pending/10 px-4 py-2 text-sm text-status-pending">{error}</p>}
            <div className="min-w-0">
              <main id="main" tabIndex={-1} className="min-w-0 scroll-mt-40 space-y-5 focus:outline-none! lg:scroll-mt-24">
                <div key={tool} data-dir={paneNav.dir || undefined} className="tab-pane min-w-0 space-y-5" data-testid="tab-pane">
                {tool === "console" && (
                  <>
                    <ConsolePro serverId={server.id} canSend={perms.console} tps={latest?.tps ?? null} running={status === "RUNNING"} status={status} crash={props.crash} playerNames={latest?.playerNames ?? []} onTool={pick} locks={locks} isProxy={isProxy(server.software)} />
                    <LiveResources history={history} onOpen={locks.resources ? undefined : () => pick("resources")} />
                  </>
                )}
                {tool === "files" && (
                  <>
                    <ToolHeader icon={<Icon className="h-5 w-5" />} title={t("panel.tool.files")}>{t("panel.files.sub")}</ToolHeader>
                    <FilesExtras serverId={server.id} onImported={() => setFilesKey((k) => k + 1)} />
                    <FileManager key={filesKey} serverId={server.id} snapshotBlocked={!perms.backups ? t("panel.files.noPerm") : server.backupSlots < 1 ? t("panel.files.noSlots") : null} backupsFull={server.backupSlots > 0 && props.backups.length >= server.backupSlots} />
                  </>
                )}
                {tool === "versions" && <VersionsTool server={server} />}
                {tool === "proxy" && <ProxySetupTool server={server} isOwner={perms.owner} />}
                {tool === "world" && <WorldManagerTool serverId={server.id} serverName={server.name} canEdit={perms.properties && perms.destructive && status !== "SUSPENDED"} />}
                {tool === "properties" && (
                  <>
                    <ToolHeader icon={<Icon className="h-5 w-5" />} title={t("panel.tool.properties")}>{t("panel.props.sub")}</ToolHeader>
                    <PropertiesEditor server={server} onOpenMotd={() => pick("motd")} canRaw={perms.files} />
                  </>
                )}
                {tool === "motd" && <MotdStudioTool serverId={server.id} serverName={server.name} iconUrl={iconUrl} players={latest?.players ?? 0} maxPlayers={latest?.maxPlayers ?? 20} edition={server.edition} bedrockEnabled={server.bedrockEnabled} />}
                {tool === "players" && <PlayerManagerTool serverId={server.id} online={latest?.playerNames ?? []} running={status === "RUNNING"} canManage={perms.players} canOp={perms.op} />}
                {tool === "icon" && <ServerIconTool serverId={server.id} serverName={server.name} iconUrl={iconUrl} onChanged={() => setIconVersion((v) => v + 1)} />}
                {tool === "resourcepack" && <ResourcePackTool serverId={server.id} canEdit={perms.properties} mcVersion={server.version} />}
                {tool === "plugins" && <PluginsTool serverId={server.id} software={server.software} version={server.version} />}
                {tool === "bedrock" && <BedrockTool server={server} canEdit={perms.properties} />}
                {tool === "backups" && (
                  <>
                    <ToolHeader icon={<Icon className="h-5 w-5" />} title={t("panel.tool.backups")}>{t("panel.backups.sub")}</ToolHeader>
                    <BackupsPanel server={server} backups={props.backups} canBackups={perms.backups} />
                  </>
                )}
                {tool === "mctools" && <MinecraftToolsTool serverId={server.id} bedrock={server.edition === "BEDROCK"} proxy={isProxy(server.software)} version={server.version} running={status === "RUNNING"} canLookup={perms.consoleView} canRestart={perms.power} canConsole={perms.console} />}
                {tool === "java" && <JavaRuntimeTool server={server} canEdit={perms.properties} />}
                {tool === "schedules" && (
                  <>
                    <ToolHeader icon={<Icon className="h-5 w-5" />} title={t("panel.tool.schedules")}>{t("panel.schedules.sub")}</ToolHeader>
                    <ScheduleBuilder serverId={server.id} tasks={props.tasks} canEdit={perms.schedules && status !== "SUSPENDED"} />
                  </>
                )}
                {tool === "resources" && <ResourceGraphs server={server} history={history} running={status === "RUNNING"} liveError={error} />}
                {tool === "profiler" && <LagProfilerTool server={server} history={history} onTool={(t) => pick(t as ToolId)} running={status === "RUNNING"} />}
                {tool === "activity" && <ActivityFeedTool serverId={server.id} />}
                {tool === "users" && (
                  <>
                    <ToolHeader icon={<Icon className="h-5 w-5" />} title={t("panel.tool.users")}>{t("panel.users.sub")}</ToolHeader>
                    <SubUsersPanel serverId={server.id} subUsers={props.subUsers} />
                  </>
                )}
                {tool === "billing" && (
                  <>
                    <ToolHeader icon={<Icon className="h-5 w-5" />} title={t("panel.tool.billing")}>{t("panel.billing.sub")}</ToolHeader>
                    <PlanCard server={server} backupsUsed={props.backups.length} />
                    <BillingPanel server={server} currency={props.currency} walletBalance={props.walletBalance} domainSuffix={props.domainSuffix} canSettings={perms.settings} canBilling={perms.billing} isStaff={perms.staff} canFiles={perms.files && perms.destructive} />
                  </>
                )}
                </div>
              </main>
            </div>
          </div>
        </div>
      </div>
      <GlobalChrome canAdmin={perms.staff} palette={false} />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} onPick={pick} locks={locks} tools={tools} serverId={server.id} status={status} canPower={perms.power && !locks.console} servers={props.servers} />
    </div>
    </AppScopeProvider>
  );
}

export function ServerPanel(props: Props) {
  return (
    <Suspense>
      <Panel {...props} />
    </Suspense>
  );
}
