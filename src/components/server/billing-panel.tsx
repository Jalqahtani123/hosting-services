"use client";

import { useEffect, useState } from "react";
import { CalendarCheck, Copy, Globe2, RefreshCcw, Eraser, TriangleAlert, Wrench } from "lucide-react";
import { Toggle } from "@/components/ui/primitives";
import { useConfirm, usePrompt } from "@/components/ui/confirm-dialog";
import { HelpTip } from "@/components/ui/help-tip";
import { parseBannerUrl } from "@/lib/listing-banner";
import { reinstallServerSoftware, wipeServerFiles } from "@/actions/danger";
import { useAction } from "@/components/ui/use-action";
import { listFreeCustomerPorts, switchServerPort } from "@/actions/network";
import { renewServer, setAutoRenew } from "@/actions/server";
import { saveServerAsTemplate, setListing } from "@/actions/advanced";
import { UpgradeWizard } from "../panel/upgrade-wizard";
import { DomainCard } from "../panel/domain-card";
import { formatMoney } from "@/lib/money";
import { dateTime } from "@/lib/utils";
import type { CtrlServer } from "./types";
import { useT } from "@/components/i18n-provider";
import { localizeMessage } from "@/lib/error-i18n";
import { pluralKey } from "@/lib/plural";

export function BillingPanel({ server, currency, walletBalance, domainSuffix, canSettings, canBilling, isStaff = false, canFiles = false }: { server: CtrlServer; currency: string; walletBalance: number; domainSuffix: string; canSettings: boolean; canBilling: boolean; isStaff?: boolean; canFiles?: boolean }) {
  const { t, lang } = useT();
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const prompt = usePrompt();
  const [banner, setBanner] = useState(server.listingBannerUrl ?? "");
  const [bannerBroken, setBannerBroken] = useState(false);
  const bannerCheck = parseBannerUrl(banner);
  const [listed, setListed] = useState(server.listed);
  const [autoRenew, setAutoRenewLocal] = useState(server.autoRenew);
  const [blurb, setBlurb] = useState(server.listingBlurb ?? "");
  const [portOptions, setPortOptions] = useState<number[]>([]);
  const [newPort, setNewPort] = useState("");
  const switchable = canSettings && server.port !== null && !server.isExternal && server.provisioner !== "EXTERNAL";
  useEffect(() => {
    if (!switchable) return;
    let alive = true;
    void listFreeCustomerPorts(server.id).then((r) => {
      if (!alive || !r.ok || !r.data) return;
      setPortOptions(r.data.ports);
      setNewPort((cur) => (r.data!.ports.includes(Number(cur)) ? cur : String(r.data!.ports[0] ?? "")));
    });
    return () => {
      alive = false;
    };
  }, [switchable, server.id, server.port]);
  const daysLeft = server.expiresAt ? Math.ceil((new Date(server.expiresAt).getTime() - Date.now()) / 86_400_000) : null;
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      {canBilling && (
        <div className="card card-pad space-y-4">
          <h3 className="flex items-center gap-2 text-lg font-semibold text-text-primary"><CalendarCheck className="h-5 w-5 text-accent-fg" /> {t("panel.tool.billing.short")}</h3>
          {server.isExternal || server.monthlyPrice === 0 ? (
            <p className="text-sm text-text-secondary">{t("panel.bill.notBilled")}</p>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-sm">
                <div className="rounded-xl bg-bg-elevated p-3"><div className="text-xs text-text-secondary">{t("panel.bill.monthly")}</div><div className="num font-mono text-xl font-semibold text-text-primary" dir="ltr">{formatMoney(server.monthlyPrice, currency)}</div></div>
                <div className="rounded-xl bg-bg-elevated p-3"><div className="text-xs text-text-secondary">{t("panel.bill.renews")}</div><div className="font-semibold text-text-primary">{dateTime(server.expiresAt, lang)}</div><div className={daysLeft !== null && daysLeft < 4 ? "text-xs text-status-pending" : "text-xs text-text-secondary"}>{daysLeft !== null ? t(pluralKey(lang, "panel.bill.daysLeft", daysLeft), { n: daysLeft }) : ""}</div></div>
              </div>
              <Toggle
                checked={autoRenew}
                onChange={async (v) => {
                  setAutoRenewLocal(v); // optimistic — flip now, roll back if the server says no
                  const r = await run(() => setAutoRenew(server.id, v));
                  if (!r.ok) setAutoRenewLocal(!v);
                }}
                label={t("panel.bill.autoRenew")}
              />
              <div className="flex items-center justify-between rounded-xl border border-border-subtle p-3 text-sm">
                <span className="text-text-secondary">{t("panel.bill.wallet")} <span className="num font-mono text-text-primary" dir="ltr">{formatMoney(walletBalance, currency)}</span></span>
                {server.isTrial ? (
                  <span className="text-xs text-text-secondary">{t("panel.bill.trial")}</span>
                ) : (
                <button className="btn-primary btn-sm" disabled={pending || walletBalance < server.monthlyPrice} onClick={async () => (await confirm({ title: t("panel.bill.renewTitle"), body: t("panel.bill.renewBody", { price: formatMoney(server.monthlyPrice, currency) }), confirmLabel: t("panel.grace.renew"), danger: false })) && run(() => renewServer(server.id))}>
                  <RefreshCcw className="h-3.5 w-3.5" /> {t("panel.bill.renew30")}
                </button>
                )}
              </div>
              {!server.isTrial && walletBalance < server.monthlyPrice && <p className="text-xs text-status-pending">{t("panel.bill.topupHint")}</p>}
            </>
          )}
        </div>
      )}
      <DomainCard server={server} domainSuffix={domainSuffix} canEdit={canSettings} isStaff={isStaff} />
      {canSettings && (
        <div className="card card-pad space-y-4">
          <h3 className="text-lg font-semibold text-text-primary">{t("panel.bill.general")}</h3>
          <div className="space-y-1" data-testid="server-name-locked">
            <span className="label">{t("panel.bill.serverName")}</span>
            <input className="input min-w-0 cursor-not-allowed opacity-70" value={server.name} readOnly aria-label={t("panel.bill.serverNameAria")} />
            <p className="text-xs text-text-secondary">{t("panel.bill.nameLocked")}</p>
          </div>
          {switchable && (
            <form
              className="space-y-2 rounded-xl border border-border-subtle p-3"
              data-testid="port-switcher"
              onSubmit={(e) => {
                e.preventDefault();
                if (newPort) void run(() => switchServerPort(server.id, Number(newPort)));
              }}
            >
              <div className="flex items-center justify-between text-sm">
                <span className="text-text-secondary">{t("panel.props.port")}</span>
                <span className="font-mono tabular-nums text-text-primary" dir="ltr" data-testid="current-port">{server.port}</span>
              </div>
              <div className="flex gap-2">
                <select className="input min-w-0 flex-1 font-mono" value={newPort} onChange={(e) => setNewPort(e.target.value)} aria-label={t("panel.bill.newPort")} data-testid="port-select" disabled={!portOptions.length}>
                  {!portOptions.length && <option value="">{t("panel.bill.noPorts")}</option>}
                  {portOptions.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
                <button className="btn-ghost" data-testid="port-apply" disabled={pending || !newPort}>{t("panel.bill.apply")}</button>
              </div>
              <p className="text-xs text-text-secondary">{t("panel.bill.portHint")}</p>
            </form>
          )}
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <dt className="text-text-secondary">{t("panel.bill.resources")}</dt><dd className="num font-mono text-text-primary" dir="ltr">{server.ramGb} GB · {server.cpuCores} vCPU · {server.storageGb} GB</dd>
            <dt className="text-text-secondary">{t("panel.bill.databases")}</dt><dd className="text-text-primary">{server.databases}</dd>
            <dt className="text-text-secondary">{t("panel.bill.node")}</dt><dd className="text-text-primary"><bdi>{server.nodeLabel ?? t("dash.card.external")}</bdi></dd>
            <dt className="text-text-secondary">{t("panel.bill.backend")}</dt><dd className="text-text-primary">{isStaff ? (server.provisioner === "MANAGED" ? t("panel.bill.managed") : server.provisioner) : t("panel.bill.managed")}</dd>
            <dt className="text-text-secondary">{t("panel.bill.owner")}</dt><dd className="text-text-primary" dir="ltr">{server.ownerEmail}</dd>
          </dl>
        </div>
      )}
      {canBilling && !server.isExternal && server.monthlyPrice > 0 && server.billingState === "ACTIVE" && (
        <div className="lg:col-span-2">
          <UpgradeWizard serverId={server.id} ramGb={server.ramGb} cpuCores={server.cpuCores} currency={currency} />
        </div>
      )}
      {canSettings && (
        <div className="card card-pad space-y-3" data-testid="directory-optin">
          <h3 className="flex items-center gap-2 text-lg font-semibold text-text-primary"><Globe2 className="h-5 w-5 text-accent-fg" /> {t("panel.tools.dir.title")}</h3>
          <p className="text-sm text-text-secondary">{t("panel.tools.dir.body").split("**/servers**").flatMap((part, i) => (i === 0 ? [part] : [<a key="l" href="/servers" className="text-accent-fg hover:underline" dir="ltr">/servers</a>, part]))}</p>
          <Toggle checked={listed} onChange={setListed} label={t("panel.tools.dir.toggle")} />
          <input className="input" value={blurb} maxLength={140} onChange={(e) => setBlurb(e.target.value)} placeholder={t("panel.tools.dir.blurb")} aria-label={t("panel.tools.dir.blurbAria")} />
          <div>
            <input className="input" value={banner} onChange={(e) => { setBanner(e.target.value); setBannerBroken(false); }} placeholder={t("panel.tools.dir.banner")} aria-label={t("panel.tools.dir.bannerAria")} data-testid="listing-banner-input" />
            {bannerCheck.error && <p className="mt-1 text-xs text-status-pending">{localizeMessage(lang, bannerCheck.error)}</p>}
          </div>
          {bannerCheck.url && !bannerBroken && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={bannerCheck.url} alt={t("panel.tools.dir.bannerAlt")} data-testid="listing-banner-preview" referrerPolicy="no-referrer" onError={() => setBannerBroken(true)} className="h-28 w-full rounded-xl border border-border-subtle object-cover" />
          )}
          {bannerCheck.url && bannerBroken && <p className="text-xs text-status-pending">{t("panel.tools.dir.bannerBroken")}</p>}
          <button className="btn-ghost btn-sm" disabled={pending || !!bannerCheck.error} onClick={() => run(() => setListing(server.id, listed, blurb, banner))}>{t("panel.tools.dir.save")}</button>
        </div>
      )}
      {canFiles && !server.isExternal && server.provisioner !== "EXTERNAL" && (
        <div className="card card-pad space-y-4 border-status-offline/30 lg:col-span-2" data-testid="danger-zone">
          <h3 className="flex items-center gap-2 text-lg font-semibold text-status-offline"><TriangleAlert className="h-5 w-5" /> {t("panel.tools.dz.title")}</h3>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2 rounded-xl border border-border-subtle p-4">
              <div className="flex items-center gap-1.5 font-semibold text-text-primary">{t("panel.tools.dz.reinstall")} <HelpTip label={t("panel.tools.dz.reinstallHelpLabel")}>{t("panel.tools.dz.reinstallHelp")}</HelpTip></div>
              <p className="text-sm text-text-secondary">{t("panel.tools.dz.reinstallBody")}</p>
              <button
                className="btn-ghost btn-sm"
                data-testid="reinstall-server"
                disabled={pending || server.status === "INSTALLING" || server.status === "SUSPENDED"}
                onClick={async () => {
                  const yes = await confirm({ title: t("panel.tools.dz.reinstallTitle"), body: t("panel.tools.dz.reinstallConfirm"), confirmLabel: t("panel.tools.dz.reinstallBtn"), typed: server.name });
                  if (yes) await run(() => reinstallServerSoftware(server.id, server.name));
                }}
              >
                <Wrench className="h-3.5 w-3.5" /> {t("panel.tools.dz.reinstallAction")}
              </button>
            </div>
            <div className="space-y-2 rounded-xl border border-status-offline/30 p-4">
              <div className="flex items-center gap-1.5 font-semibold text-text-primary">{t("panel.tools.dz.wipe")} <HelpTip label={t("panel.tools.dz.wipeHelpLabel")}>{t("panel.tools.dz.wipeHelp")}</HelpTip></div>
              <p className="text-sm text-text-secondary">{t("panel.tools.dz.wipeBody")}</p>
              <button
                className="btn-danger btn-sm"
                data-testid="wipe-server"
                disabled={pending || server.status === "INSTALLING" || server.status === "SUSPENDED"}
                onClick={async () => {
                  const yes = await confirm({ title: t("panel.tools.dz.wipeTitle"), body: t("panel.tools.dz.wipeConfirm"), confirmLabel: t("panel.tools.dz.wipeBtn"), typed: server.name });
                  if (yes) await run(() => wipeServerFiles(server.id, server.name));
                }}
              >
                <Eraser className="h-3.5 w-3.5" /> {t("panel.tools.dz.wipe")}
              </button>
            </div>
          </div>
        </div>
      )}
      {isStaff && (
        <div className="card card-pad space-y-3">
          <h3 className="flex items-center gap-2 text-lg font-semibold text-text-primary"><Copy className="h-5 w-5 text-accent-fg" /> {t("panel.tools.tpl.title")}</h3>
          <p className="text-sm text-text-secondary">{t("panel.tools.tpl.body")}</p>
          <button
            className="btn-ghost btn-sm"
            data-testid="save-template"
            disabled={pending}
            onClick={async () => {
              const n = await prompt({ title: t("panel.tools.tpl.promptTitle"), label: t("panel.tools.tpl.label"), defaultValue: t("panel.tools.tpl.default", { name: server.name }), confirmLabel: t("panel.tools.tpl.btn") });
              if (n) void run(() => saveServerAsTemplate(server.id, n), { refresh: false });
            }}
          >
            {t("panel.tools.tpl.btnShort")}
          </button>
        </div>
      )}
    </div>
  );
}
