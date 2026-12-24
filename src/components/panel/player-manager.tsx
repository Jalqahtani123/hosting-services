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
import { InventoryEditor, type EditorPlayer } from "./inventory-editor";
import { PanelCard, ToolHeader } from "./tool-header";

type Tab = "online" | "whitelist" | "ops" | "banned" | "saved";

function Avatar({ name }: { name: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`https://mc-heads.net/avatar/${encodeURIComponent(name)}/32`} alt="" className="h-8 w-8 rounded-md bg-bg-elevated" loading="lazy" />;
}

export function PlayerManagerTool({ serverId, online, running, canManage = true, canOp = true }: { serverId: string; online: string[]; running: boolean; canManage?: boolean; canOp?: boolean }) {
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
      const r = await prompt({ title: `${action === "ban" ? "Ban" : "Kick"} ${player}`, label: "Reason (optional)", confirmLabel: action === "ban" ? "Ban player" : "Kick player", optional: true, maxLength: 200 });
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
      <ToolHeader icon={<Users className="h-5 w-5" />} title="Player Manager">
        See who&apos;s online and manage who can join. <b>Whitelist</b> = only listed players may join (turn it on in Properties). <b>OPs</b> = admins who can use
        every command. Works even while the server is offline.
      </ToolHeader>
      <Tabs
        tabs={[
          { id: "online", label: `Online (${online.length})` },
          { id: "whitelist", label: `Whitelist (${lists.whitelist.length})` },
          { id: "ops", label: `OPs (${lists.ops.length})` },
          { id: "banned", label: `Banned (${lists.banned.length})` },
          ...(canInspect ? [{ id: "saved" as const, label: `Saved data (${saved.length})` }] : []),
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
            <input className="input max-w-xs" value={name} onChange={(e) => setName(e.target.value)} placeholder="Minecraft username" aria-label="Player name" />
            <button className="btn-primary" disabled={pending}>
              <Plus className="h-4 w-4" /> {tab === "whitelist" ? "Add to whitelist" : tab === "ops" ? "Make operator" : "Ban player"}
            </button>
          </form>
        )}
        {entries.length === 0 ? (
          <EmptyState icon={<ListChecks className="h-8 w-8" />} title={tab === "online" ? (running ? "Nobody is online right now" : "The server is offline") : tab === "saved" ? "No player has saved data in this world yet" : "This list is empty"} />
        ) : (
          <ul className="divide-y divide-border-subtle">
            {entries.map((p) => (
              <li key={p.name} className="flex flex-wrap items-center gap-3 py-2">
                <Avatar name={p.name} />
                <span className="flex-1 font-medium text-text-primary">{p.name}</span>
                {p.reason && <span className="text-xs text-text-secondary">{p.reason}</span>}
                {canInspect && (
                  <button
                    className="btn-ghost btn-sm"
                    data-testid={`inspect-inventory-${p.name}`}
                    onClick={() => inspect(p)}
                    disabled={!p.uuid && !invPlayers?.some((i) => i.name.toLowerCase() === p.name.toLowerCase())}
                    title="View and edit this player's inventory and ender chest"
                  >
                    <Backpack className="h-3.5 w-3.5" /> Inspect inventory
                  </button>
                )}
                {tab === "saved" ? null : tab === "online" ? (
                  <div className="flex gap-1">
                    {canManage && <button className="btn-ghost btn-sm" onClick={() => act("kick", p.name)} title="Kick, removes them, they can rejoin"><DoorOpen className="h-3.5 w-3.5" /> Kick</button>}
                    {canManage && <button className="btn-ghost btn-sm" onClick={() => act("ban", p.name)} title="Ban, blocks them from joining"><Ban className="h-3.5 w-3.5" /> Ban</button>}
                    {canOp && <button className="btn-ghost btn-sm" onClick={() => act("op", p.name)} title="Make operator (admin)"><Crown className="h-3.5 w-3.5" /> OP</button>}
                  </div>
                ) : (tab === "ops" ? canOp : canManage) && (
                  <button className="btn-ghost btn-sm" onClick={() => act(removeAction[tab]!, p.name)}>
                    {tab === "banned" ? <><ShieldOff className="h-3.5 w-3.5" /> Unban</> : <><UserMinus className="h-3.5 w-3.5" /> Remove</>}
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
