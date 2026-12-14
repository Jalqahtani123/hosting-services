"use client";

import { useState } from "react";
import { Tabs } from "@/components/ui/primitives";
import type { CtrlProps } from "./types";
import { Overview } from "./overview";
import { ConsolePanel } from "./console";
import { FileManager } from "./file-manager";
import { PropertiesEditor } from "./properties-editor";
import { BackupsPanel } from "./backups-panel";
import { SubUsersPanel } from "./subusers-panel";
import { BillingPanel } from "./billing-panel";

type Tab = "overview" | "console" | "files" | "properties" | "backups" | "users" | "settings";

export function ControlCenter(props: CtrlProps) {
  const { server, perms } = props;
  const external = server.provisioner === "EXTERNAL";
  const tabs: { id: Tab; label: string; show: boolean }[] = [
    { id: "overview", label: "Overview", show: true },
    { id: "console", label: "Console", show: perms.console && !external },
    { id: "files", label: "Files & Plugins", show: perms.files && !external },
    { id: "properties", label: "Properties & Startup", show: perms.settings && !external },
    { id: "backups", label: "Backups & Schedules", show: (perms.backups || perms.settings) && !external },
    { id: "users", label: "Sub-users", show: perms.subusers },
    { id: "settings", label: "Billing & Settings", show: perms.billing || perms.settings },
  ];
  const visible = tabs.filter((t) => t.show);
  const [tab, setTab] = useState<Tab>("overview");
  return (
    <div className="space-y-5">
      <Tabs tabs={visible.map(({ id, label }) => ({ id, label }))} value={tab} onChange={setTab} />
      {tab === "overview" && <Overview {...props} />}
      {tab === "console" && <ConsolePanel serverId={server.id} canSend={perms.console} />}
      {tab === "files" && <FileManager serverId={server.id} />}
      {tab === "properties" && <PropertiesEditor server={server} />}
      {tab === "backups" && <BackupsPanel server={server} backups={props.backups} tasks={props.tasks} canBackups={perms.backups} canSettings={perms.settings} />}
      {tab === "users" && <SubUsersPanel serverId={server.id} subUsers={props.subUsers} />}
      {tab === "settings" && <BillingPanel server={server} currency={props.currency} walletBalance={props.walletBalance} domainSuffix={props.domainSuffix} canSettings={perms.settings} canBilling={perms.billing} />}
    </div>
  );
}
