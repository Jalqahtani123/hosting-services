"use client";

import { useCallback, useEffect, useState } from "react";
import { Backpack, Ban, Crown, DoorOpen, ListChecks, Plus, ShieldOff, UserMinus, Users } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { EmptyState, Tabs } from "@/components/ui/primitives";
import { usePrompt } from "@/components/ui/confirm-dialog";
import { getPlayers, playerAction, type PlayerAction } from "@/actions/tools";
import { listInventoryPlayersAction } from "@/actions/inventory";
import type { PlayerLists } from "@/lib/players";
import type { InvPlayer } from "@/lib/player-inventory";
import { useT } from "@/components/i18n-provider";
import { InventoryEditor, type EditorPlayer } from "./inventory-editor";
import { PanelCard, ToolHeader } from "./tool-header";

type Tab = "online" | "whitelist" | "ops" | "banned" | "saved";

function Avatar({ name }: { name: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`https://mc-heads.net/avatar/${encodeURIComponent(name)}/32`} alt="" className="h-8 w-8 rounded-md bg-bg-elevated" loading="lazy" />;
}

export function PlayerManagerTool({ serverId, online, running, canManage = true, canOp = true }: { serverId: string; online: string[]; running: boolean; canManage?: boolean; canOp?: boolean }) {
  const { t, rich } = useT();
  const { run, pending } = useAction();
  const prompt = usePrompt();
  const [tab, setTab] = useState<Tab>("online");
  const [lists, setLists] = useState<PlayerLists>({ whitelist: [], ops: [], banned: [] });
  const [name, setName] = useState("");
  // null = the viewer may not use the inventory editor (or it hasn't loaded yet)
  const [invPlayers, setInvPlayers] = useState<InvPlayer[] | null>(null);
  const [editing, setEditing] = useState<EditorPlayer | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);

  const load = useCallback(() => getPlayers(serverId).then((r) => r.ok && r.data && setLists(r.data)), [serverId]);
  useEffect(() => {
    void load();
  }, [load]);
  const loadInv = useCallback(() => listInventoryPlayersAction(serverId).then((r) => setInvPlayers(r.ok && r.data ? r.data : null)), [serverId]);
  useEffect(() => {
    void loadInv();
  }, [loadInv, online.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  function inspect(p: { name: string; uuid?: string }) {
    const known = invPlayers?.find((i) => (p.uuid ? i.uuid === p.uuid.toLowerCase() : i.name.toLowerCase() === p.name.toLowerCase()));
    const uuid = (p.uuid ?? known?.uuid)?.toLowerCase();
    if (!uuid) return;
    setEditing({ uuid, name: known?.name ?? p.name, online: known?.online ?? online.some((n) => n.toLowerCase() === p.name.toLowerCase()) });
    setEditorOpen(true);
  }

  async function act(action: PlayerAction, player: string) {
    let reason: string | undefined;
    if (action === "ban" || action === "kick") {
      const r = await prompt({ title: t(action === "ban" ? "panel.tools.pl.promptBan" : "panel.tools.pl.promptKick", { name: player }), label: t("panel.tools.pl.reason"), confirmLabel: action === "ban" ? t("panel.tools.pl.banPlayer") : t("panel.tools.pl.kickBtn"), optional: true, maxLength: 200 });
      if (r === null) return;
      reason = r || undefined;
    }
    const r = await run(() => playerAction(serverId, action, player, reason), { refresh: false });
    // running servers write the JSON files a moment after the command
    if (r.ok) setTimeout(() => void load(), running ? 1500 : 0);
  }

  const addAction: Partial<Record<Tab, PlayerAction>> = { whitelist: "whitelist_add", ops: "op", banned: "ban" };
  const removeAction: Partial<Record<Tab, PlayerAction>> = { whitelist: "whitelist_remove", ops: "deop", banned: "pardon" };
  const saved = (invPlayers ?? []).filter((p) => p.hasData);
  const entries: { name: string; reason?: string; uuid?: string }[] =
    tab === "online" ? online.map((n) => ({ name: n })) : tab === "saved" ? saved.map((p) => ({ name: p.name, uuid: p.uuid })) : lists[tab];
  const canInspect = invPlayers !== null;

  return (
    <div className="space-y-5">
      <ToolHeader icon={<Users className="h-5 w-5" />} title={t("panel.tool.players")}>
        {rich("panel.tools.pl.sub")}
      </ToolHeader>
      <Tabs
        tabs={[
          { id: "online", label: t("panel.tools.pl.tabOnline", { n: online.length }) },
          { id: "whitelist", label: t("panel.tools.pl.tabWhitelist", { n: lists.whitelist.length }) },
          { id: "ops", label: t("panel.tools.pl.tabOps", { n: lists.ops.length }) },
          { id: "banned", label: t("panel.tools.pl.tabBanned", { n: lists.banned.length }) },
          ...(canInspect ? [{ id: "saved" as const, label: t("panel.tools.pl.tabSaved", { n: saved.length }) }] : []),
        ]}
        value={tab}
        onChange={setTab}
      />
      <PanelCard className="space-y-4">
        {tab !== "online" && tab !== "saved" && (
          <form
            className="flex gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!name.trim()) return;
              await act(addAction[tab]!, name.trim());
              setName("");
            }}
          >
            <input dir="ltr" className="input max-w-xs text-start" value={name} onChange={(e) => setName(e.target.value)} placeholder={t("panel.tools.pl.username")} aria-label={t("panel.tools.pl.nameAria")} />
            <button className="btn-primary" disabled={pending}>
              <Plus className="h-4 w-4" /> {tab === "whitelist" ? t("panel.tools.pl.addWhitelist") : tab === "ops" ? t("panel.tools.pl.makeOp") : t("panel.tools.pl.banPlayer")}
            </button>
          </form>
        )}
        {entries.length === 0 ? (
          <EmptyState icon={<ListChecks className="h-8 w-8" />} title={tab === "online" ? (running ? t("panel.tools.pl.emptyOnline") : t("panel.tools.pl.emptyOffline")) : tab === "saved" ? t("panel.tools.pl.emptySaved") : t("panel.tools.pl.emptyList")} />
        ) : (
          <ul className="divide-y divide-border-subtle">
            {entries.map((p) => (
              <li key={p.name} className="flex flex-wrap items-center gap-3 py-2">
                <Avatar name={p.name} />
                <span dir="ltr" className="flex-1 text-start font-medium text-text-primary">{p.name}</span>
                {p.reason && <span className="text-xs text-text-secondary">{p.reason}</span>}
                {canInspect && (
                  <button
                    className="btn-ghost btn-sm"
                    data-testid={`inspect-inventory-${p.name}`}
                    onClick={() => inspect(p)}
                    disabled={!p.uuid && !invPlayers?.some((i) => i.name.toLowerCase() === p.name.toLowerCase())}
                    title={t("panel.tools.pl.inspectTitle")}
                  >
                    <Backpack className="h-3.5 w-3.5" /> {t("panel.tools.pl.inspect")}
                  </button>
                )}
                {tab === "saved" ? null : tab === "online" ? (
                  <div className="flex gap-1">
                    {canManage && <button className="btn-ghost btn-sm" onClick={() => act("kick", p.name)} title={t("panel.tools.pl.kickTitle")}><DoorOpen className="h-3.5 w-3.5" /> {t("panel.tools.pl.kick")}</button>}
                    {canManage && <button className="btn-ghost btn-sm" onClick={() => act("ban", p.name)} title={t("panel.tools.pl.banTitle")}><Ban className="h-3.5 w-3.5" /> {t("panel.tools.pl.ban")}</button>}
                    {canOp && <button className="btn-ghost btn-sm" onClick={() => act("op", p.name)} title={t("panel.tools.pl.opTitle")}><Crown className="h-3.5 w-3.5" /> {t("panel.tools.pl.op")}</button>}
                  </div>
                ) : (tab === "ops" ? canOp : canManage) && (
                  <button className="btn-ghost btn-sm" onClick={() => act(removeAction[tab]!, p.name)}>
                    {tab === "banned" ? <><ShieldOff className="h-3.5 w-3.5" /> {t("panel.tools.pl.unban")}</> : <><UserMinus className="h-3.5 w-3.5" /> {t("panel.tools.pl.remove")}</>}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </PanelCard>
      <InventoryEditor serverId={serverId} player={editing} open={editorOpen} onClose={() => setEditorOpen(false)} />
    </div>
  );
}
