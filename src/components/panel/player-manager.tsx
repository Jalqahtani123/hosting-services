"use client";

import { useCallback, useEffect, useState } from "react";
import { Ban, Crown, DoorOpen, ListChecks, Plus, ShieldOff, UserMinus, Users } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { EmptyState, Tabs } from "@/components/ui/primitives";
import { getPlayers, playerAction, type PlayerAction } from "@/actions/tools";
import type { PlayerLists } from "@/lib/players";
import { PanelCard, ToolHeader } from "./tool-header";

type Tab = "online" | "whitelist" | "ops" | "banned";

function Avatar({ name }: { name: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`https://mc-heads.net/avatar/${encodeURIComponent(name)}/32`} alt="" className="h-8 w-8 rounded-md bg-white/5" loading="lazy" />;
}

export function PlayerManagerTool({ serverId, online, running }: { serverId: string; online: string[]; running: boolean }) {
  const { run, pending } = useAction();
  const [tab, setTab] = useState<Tab>("online");
  const [lists, setLists] = useState<PlayerLists>({ whitelist: [], ops: [], banned: [] });
  const [name, setName] = useState("");

  const load = useCallback(() => getPlayers(serverId).then((r) => r.ok && r.data && setLists(r.data)), [serverId]);
  useEffect(() => {
    void load();
  }, [load]);

  async function act(action: PlayerAction, player: string) {
    const reason = action === "ban" || action === "kick" ? prompt(`Reason for ${action === "ban" ? "banning" : "kicking"} ${player}? (optional)`) ?? undefined : undefined;
    const r = await run(() => playerAction(serverId, action, player, reason), { refresh: false });
    // running servers write the JSON files a moment after the command
    if (r.ok) setTimeout(() => void load(), running ? 1500 : 0);
  }

  const addAction: Partial<Record<Tab, PlayerAction>> = { whitelist: "whitelist_add", ops: "op", banned: "ban" };
  const removeAction: Partial<Record<Tab, PlayerAction>> = { whitelist: "whitelist_remove", ops: "deop", banned: "pardon" };
  const entries: { name: string; reason?: string }[] = tab === "online" ? online.map((n) => ({ name: n })) : lists[tab];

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
        ]}
        value={tab}
        onChange={setTab}
      />
      <PanelCard className="space-y-4">
        {tab !== "online" && (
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
          <EmptyState icon={<ListChecks className="h-8 w-8" />} title={tab === "online" ? (running ? "Nobody is online right now" : "The server is offline") : "This list is empty"} />
        ) : (
          <ul className="divide-y divide-white/5">
            {entries.map((p) => (
              <li key={p.name} className="flex flex-wrap items-center gap-3 py-2">
                <Avatar name={p.name} />
                <span className="flex-1 font-medium text-white">{p.name}</span>
                {p.reason && <span className="text-xs text-slate-500">{p.reason}</span>}
                {tab === "online" ? (
                  <div className="flex gap-1">
                    <button className="btn-ghost btn-sm" onClick={() => act("kick", p.name)} title="Kick — removes them, they can rejoin"><DoorOpen className="h-3.5 w-3.5" /> Kick</button>
                    <button className="btn-ghost btn-sm" onClick={() => act("ban", p.name)} title="Ban — blocks them from joining"><Ban className="h-3.5 w-3.5" /> Ban</button>
                    <button className="btn-ghost btn-sm" onClick={() => act("op", p.name)} title="Make operator (admin)"><Crown className="h-3.5 w-3.5" /> OP</button>
                  </div>
                ) : (
                  <button className="btn-ghost btn-sm" onClick={() => act(removeAction[tab]!, p.name)}>
                    {tab === "banned" ? <><ShieldOff className="h-3.5 w-3.5" /> Unban</> : <><UserMinus className="h-3.5 w-3.5" /> Remove</>}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </PanelCard>
    </div>
  );
}
