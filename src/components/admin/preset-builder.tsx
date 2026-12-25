"use client";

import { upsertProperty } from "@/lib/preset-properties";
import { useState } from "react";
import { DndContext, DragOverlay, pointerWithin, rectIntersection, type CollisionDetection, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy, arrayMove } from "@dnd-kit/sortable";
import { Boxes, FileCode2, Package, Plus, Puzzle, Save, Trash2, X } from "lucide-react";
import { useDndSensors, SortableItem, DragHandle, Draggable, Droppable } from "@/components/dnd";
import { useAction } from "@/components/ui/use-action";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Toggle, Field, Modal } from "@/components/ui/primitives";
import { deletePreset, reorderPresets, saveLibrary, savePreset } from "@/actions/admin/catalog";
import { BUILTIN_LIBRARY, type PresetItem, type PresetItemKind } from "@/lib/catalog";
import { BEDROCK_SOFTWARE, JAVA_SOFTWARE, SOFTWARE_INFO, versionsFor } from "@/lib/minecraft";
import { cn, uid } from "@/lib/utils";
import type { Software } from "@prisma/client";

type Preset = {
  id?: string; name: string; description: string | null; icon: string; edition: "JAVA" | "BEDROCK"; software: Software; version: string;
  recommendedRamGb: number; javaVersion: number | null; items: PresetItem[]; properties: Record<string, string>; featured: boolean; active: boolean;
};

const KIND_ICON: Record<PresetItemKind, React.ReactNode> = {
  PLUGIN: <Puzzle className="h-4 w-4 text-text-primary" />,
  MOD: <Package className="h-4 w-4 text-accent-primary" />,
  CONFIG: <FileCode2 className="h-4 w-4 text-status-pending" />,
};

const collision: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  return hits.length ? hits : rectIntersection(args);
};

function blank(): Preset {
  return { name: "New preset", description: "", icon: "🧱", edition: "JAVA", software: "PAPER", version: "1.21.11", recommendedRamGb: 4, javaVersion: null, items: [], properties: {}, featured: true, active: true };
}

export function PresetBuilder({ presets: initial, library: initialLibrary }: { presets: Preset[]; library: PresetItem[] }) {
  const confirm = useConfirm();
  const sensors = useDndSensors();
  const { run, pending } = useAction();
  const [presets, setPresets] = useState(initial);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [draft, setDraft] = useState<Preset>(initial[0] ?? blank());
  const [library, setLibrary] = useState(initialLibrary);
  const [filter, setFilter] = useState<"ALL" | PresetItemKind>("ALL");
  const [dragLabel, setDragLabel] = useState<string | null>(null);
  const [newItem, setNewItem] = useState<PresetItem | null>(null);
  const [newProp, setNewProp] = useState({ key: "", value: "" });

  const palette = [...BUILTIN_LIBRARY, ...library].filter((i) => filter === "ALL" || i.kind === filter);

  function select(i: number) {
    setSelectedIdx(i);
    setDraft(presets[i] ?? blank());
  }

  function addItem(item: PresetItem, index?: number) {
    const copy = { ...item, id: uid("it") };
    setDraft((d) => {
      const items = [...d.items];
      items.splice(index ?? items.length, 0, copy);
      return { ...d, items };
    });
  }

  function onEnd(e: DragEndEvent) {
    setDragLabel(null);
    if (!e.over) return;
    const a = String(e.active.id);
    const over = String(e.over.id);
    if (a.startsWith("lib:")) {
      const item = [...BUILTIN_LIBRARY, ...library].find((x) => x.id === a.slice(4));
      if (!item) return;
      const idx = over.startsWith("item:") ? draft.items.findIndex((x) => x.id === over.slice(5)) : undefined;
      if (over === "bundle" || over.startsWith("item:")) addItem(item, idx !== undefined && idx >= 0 ? idx : undefined);
    } else if (a.startsWith("item:") && over.startsWith("item:") && a !== over) {
      setDraft((d) => ({ ...d, items: arrayMove(d.items, d.items.findIndex((x) => x.id === a.slice(5)), d.items.findIndex((x) => x.id === over.slice(5))) }));
    }
  }

  const sw = draft.edition === "JAVA" ? JAVA_SOFTWARE : BEDROCK_SOFTWARE;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="display text-2xl">Modpack & preset builder</h1>
          <p className="text-sm text-text-secondary">Drag plugins, mods and config snippets from the library into a bundle. Customers install it in one click at checkout.</p>
        </div>
        <button className="btn-ghost" onClick={() => { setSelectedIdx(-1); setDraft(blank()); }}><Plus className="h-4 w-4" /> New preset</button>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[260px_minmax(0,1fr)_300px]">
        {/* preset list */}
        <div className="card p-3">
          <div className="mb-2 px-1 text-xs uppercase tracking-wide text-text-secondary">Presets (drag to reorder)</div>
          <DndContext
            sensors={sensors}
            onDragEnd={(e) => {
              if (!e.over || e.active.id === e.over.id) return;
              const from = presets.findIndex((p) => p.id === e.active.id);
              const to = presets.findIndex((p) => p.id === e.over!.id);
              const next = arrayMove(presets, from, to);
              setPresets(next);
              if (selectedIdx === from) setSelectedIdx(to);
              void run(() => reorderPresets(next.map((p) => p.id!)), { silent: true, refresh: false });
            }}
          >
            <SortableContext items={presets.map((p) => p.id!)} strategy={verticalListSortingStrategy}>
              <div className="space-y-1">
                {presets.map((p, i) => (
                  <SortableItem key={p.id} id={p.id!}>
                    {(h) => (
                      <div className={cn("flex items-center gap-2 rounded-xl px-2 py-2", selectedIdx === i ? "bg-bg-elevated" : "hover:bg-bg-elevated")}>
                        <DragHandle {...h} />
                        <button className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => select(i)}>
                          <span className="text-xl">{p.icon}</span>
                          <span className="min-w-0">
                            <span className={cn("block truncate text-sm font-semibold", p.active ? "text-text-primary" : "text-text-secondary line-through")}>{p.name}</span>
                            <span className="text-xs text-text-secondary">{p.items.length === 1 ? "1 item" : `${p.items.length} items`} · {SOFTWARE_INFO[p.software].label}</span>
                          </span>
                        </button>
                      </div>
                    )}
                  </SortableItem>
                ))}
              </div>
            </SortableContext>
          </DndContext>
        </div>

        <DndContext sensors={sensors} collisionDetection={collision} onDragStart={(e) => setDragLabel(String(e.active.data.current?.label ?? ""))} onDragEnd={onEnd}>
          {/* editor */}
          <div className="card card-pad space-y-4">
            <div className="grid gap-3 sm:grid-cols-[80px_1fr]">
              <Field label="Icon"><input className="input text-center text-2xl" value={draft.icon} onChange={(e) => setDraft({ ...draft, icon: e.target.value })} maxLength={4} /></Field>
              <Field label="Name"><input className="input text-lg font-semibold" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Field>
            </div>
            <Field label="Description"><input className="input" value={draft.description ?? ""} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></Field>
            <div className="grid gap-3 sm:grid-cols-4">
              <Field label="Edition">
                <select className="input" value={draft.edition} onChange={(e) => { const ed = e.target.value as "JAVA" | "BEDROCK"; const s = ed === "JAVA" ? "PAPER" : "BEDROCK"; setDraft({ ...draft, edition: ed, software: s, version: versionsFor(s)[0] }); }}>
                  <option value="JAVA">Java</option>
                  <option value="BEDROCK">Bedrock</option>
                </select>
              </Field>
              <Field label="Software">
                <select className="input" value={draft.software} onChange={(e) => { const s = e.target.value as Software; setDraft({ ...draft, software: s, version: versionsFor(s).includes(draft.version) ? draft.version : versionsFor(s)[0] }); }}>
                  {sw.map((s) => <option key={s} value={s}>{SOFTWARE_INFO[s].label}{SOFTWARE_INFO[s].kind === "proxy" ? " (proxy, requires backend servers)" : ""}</option>)}
                </select>
              </Field>
              <Field label="Version">
                <select className="input" value={draft.version} onChange={(e) => setDraft({ ...draft, version: e.target.value })}>
                  {versionsFor(draft.software).map((v) => <option key={v}>{v}</option>)}
                </select>
              </Field>
              <Field label="Recommended RAM"><input className="input" type="number" min={1} value={draft.recommendedRamGb} onChange={(e) => setDraft({ ...draft, recommendedRamGb: Number(e.target.value) })} /></Field>
            </div>
            <Field label="Java runtime (auto-selected on install)">
              <select className="input max-w-xs" value={draft.javaVersion ?? ""} onChange={(e) => setDraft({ ...draft, javaVersion: e.target.value ? Number(e.target.value) : null })}>
                <option value="">Automatic for the Minecraft version</option>
                {[25, 21, 17, 8].map((v) => <option key={v} value={v}>Java {v}</option>)}
              </select>
            </Field>

            <div>
              <span className="label">Bundle contents</span>
              <Droppable id="bundle" className="min-h-40 rounded-2xl border-2 border-dashed border-border-subtle p-3 transition" activeClassName="border-border-strong bg-bg-elevated">
                <SortableContext items={draft.items.map((i) => `item:${i.id}`)} strategy={verticalListSortingStrategy}>
                  <div className="space-y-2">
                    {draft.items.map((item) => (
                      <SortableItem key={item.id} id={`item:${item.id}`} data={{ label: item.name }}>
                        {(h) => (
                          <div className="min-w-0 rounded-xl border border-border-subtle bg-bg-canvas p-2">
                            <div className="flex min-w-0 items-center gap-2">
                              <DragHandle {...h} />
                              {KIND_ICON[item.kind]}
                              <span className="min-w-0 flex-1 truncate text-sm font-medium text-text-primary" title={item.name}>{item.name}</span>
                              <span className="hidden max-w-[40%] truncate font-mono text-[11px] text-text-secondary sm:inline">{item.modrinth ? `modrinth:${item.modrinth}` : item.url ? "url" : item.path}</span>
                              <button className="shrink-0 rounded p-1 coarse:inline-flex coarse:min-h-11 coarse:min-w-11 coarse:items-center coarse:justify-center text-text-secondary hover:text-status-offline" onClick={() => setDraft({ ...draft, items: draft.items.filter((x) => x.id !== item.id) })} aria-label="Remove"><X className="h-4 w-4" /></button>
                            </div>
                            {item.kind === "CONFIG" && (
                              <div className="mt-2 space-y-1 pl-8">
                                <input className="input !py-1 font-mono text-xs" value={item.path ?? ""} onChange={(e) => setDraft({ ...draft, items: draft.items.map((x) => (x.id === item.id ? { ...x, path: e.target.value } : x)) })} aria-label="File path" />
                                <textarea className="input h-20 font-mono text-xs" value={item.content ?? ""} onChange={(e) => setDraft({ ...draft, items: draft.items.map((x) => (x.id === item.id ? { ...x, content: e.target.value } : x)) })} aria-label="File contents" />
                              </div>
                            )}
                          </div>
                        )}
                      </SortableItem>
                    ))}
                  </div>
                </SortableContext>
                {draft.items.length === 0 && (
                  <div className="flex h-32 flex-col items-center justify-center text-sm text-text-secondary">
                    <Boxes className="mb-2 h-8 w-8" /> <span className="font-medium text-text-primary" data-testid="preset-empty">No items in this preset yet</span><span className="mt-1">Drag plugins, mods and configs here to add them.</span>
                  </div>
                )}
              </Droppable>
              <p className="mt-1 text-xs text-text-secondary">Plugins/mods with a Modrinth slug are resolved for the server version automatically (itzg MODRINTH_PROJECTS). Configs named <code>server.properties.preset</code> are merged into server.properties.</p>
            </div>

            <div>
              <span className="label">server.properties overrides</span>
              <div className="space-y-1">
                {Object.entries(draft.properties).map(([k, v]) => (
                  <div key={k} className="flex gap-2">
                    <input className="input !py-1 font-mono text-xs" value={k} readOnly aria-label="Key" />
                    <input className="input !py-1 font-mono text-xs" value={v} onChange={(e) => setDraft({ ...draft, properties: { ...draft.properties, [k]: e.target.value } })} aria-label={`Value for ${k}`} />
                    <button className="btn-ghost btn-sm" onClick={() => { const p = { ...draft.properties }; delete p[k]; setDraft({ ...draft, properties: p }); }} aria-label="Remove"><X className="h-3.5 w-3.5" /></button>
                  </div>
                ))}
                <div className="flex gap-2">
                  <input className="input !py-1 font-mono text-xs" placeholder="difficulty" value={newProp.key} onChange={(e) => setNewProp({ ...newProp, key: e.target.value })} aria-label="New key" />
                  <input className="input !py-1 font-mono text-xs" placeholder="hard" value={newProp.value} onChange={(e) => setNewProp({ ...newProp, value: e.target.value })} aria-label="New value" />
                  <button className="btn-ghost btn-sm" onClick={() => { if (newProp.key.trim()) { setDraft({ ...draft, properties: upsertProperty(draft.properties, newProp.key, newProp.value) }); setNewProp({ key: "", value: "" }); } }} aria-label="Add property" title="Add property"><Plus className="h-3.5 w-3.5" /></button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-4">
              <div className="flex gap-4">
                <Toggle checked={draft.featured} onChange={(v) => setDraft({ ...draft, featured: v })} label="Featured" />
                <Toggle checked={draft.active} onChange={(v) => setDraft({ ...draft, active: v })} label="Active" />
              </div>
              <div className="flex gap-2">
                {draft.id && (
                  <button className="btn-ghost text-status-offline" onClick={async () => { if (await confirm({ title: `Delete preset ${draft.name}?`, confirmLabel: "Delete preset" })) { const r = await run(() => deletePreset(draft.id!)); if (r.ok) select(0); } }}>
                    <Trash2 className="h-4 w-4" /> Delete
                  </button>
                )}
                <button className="btn-primary" disabled={pending} onClick={() => run(() => savePreset({ ...draft, description: draft.description || null }))}><Save className="h-4 w-4" /> Save preset</button>
              </div>
            </div>
          </div>

          {/* library */}
          <div className="card flex min-w-0 max-h-[calc(100vh-10rem)] flex-col p-3">
            <div className="mb-2 flex items-center justify-between px-1">
              <span className="text-xs uppercase tracking-wide text-text-secondary">Library</span>
              <button className="text-xs text-text-primary hover:underline" onClick={() => setNewItem({ id: uid("lib_custom"), kind: "PLUGIN", name: "", modrinth: "", url: "" })}>+ Custom item</button>
            </div>
            <div className="mb-2 flex gap-1">
              {(["ALL", "PLUGIN", "MOD", "CONFIG"] as const).map((k) => (
                <button key={k} onClick={() => setFilter(k)} className={cn("coarse:min-h-11 coarse:min-w-11 rounded-lg px-2 py-0.5 text-xs", filter === k ? "bg-bg-elevated text-text-primary" : "text-text-secondary hover:bg-bg-elevated")}>{k}</button>
              ))}
            </div>
            <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto overflow-x-hidden scrollbar-thin">
              {palette.map((item) => {
                const custom = library.some((l) => l.id === item.id);
                return (
                  <div key={item.id} className="flex min-w-0 items-center gap-1">
                    <Draggable id={`lib:${item.id}`} data={{ label: item.name }} className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 rounded-xl border border-border-subtle bg-bg-canvas px-2.5 py-2 hover:border-border-strong">
                        {KIND_ICON[item.kind]}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm text-text-primary" title={item.name}>{item.name}</span>
                          {item.description && <span className="block truncate text-[11px] text-text-secondary">{item.description}</span>}
                        </span>
                      </div>
                    </Draggable>
                    <button className="shrink-0 rounded p-1 coarse:inline-flex coarse:min-h-11 coarse:min-w-11 coarse:items-center coarse:justify-center text-text-secondary hover:text-text-primary" onClick={() => addItem(item)} aria-label={`Add ${item.name}`}><Plus className="h-4 w-4" /></button>
                    {custom && (
                      <button
                        className="shrink-0 rounded p-1 coarse:inline-flex coarse:min-h-11 coarse:min-w-11 coarse:items-center coarse:justify-center text-text-secondary hover:text-status-offline"
                        onClick={async () => {
                          const next = library.filter((l) => l.id !== item.id);
                          const r = await run(() => saveLibrary(next), { refresh: false });
                          if (r.ok) setLibrary(next);
                        }}
                        aria-label={`Remove ${item.name} from library`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
          <DragOverlay>{dragLabel && <div className="card px-3 py-2 text-sm text-text-primary">{dragLabel}</div>}</DragOverlay>
        </DndContext>
      </div>

      <Modal open={!!newItem} onClose={() => setNewItem(null)} title="Add custom library item">
        {newItem && (
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              const clean: PresetItem = { ...newItem, modrinth: newItem.modrinth || undefined, url: newItem.url || undefined, path: newItem.path || undefined, content: newItem.content || undefined };
              const next = [...library, clean];
              const r = await run(() => saveLibrary(next), { refresh: false });
              if (r.ok) {
                setLibrary(next);
                setNewItem(null);
              }
            }}
          >
            <Field label="Type">
              <select className="input" value={newItem.kind} onChange={(e) => setNewItem({ ...newItem, kind: e.target.value as PresetItemKind })}>
                <option value="PLUGIN">Plugin</option>
                <option value="MOD">Mod</option>
                <option value="CONFIG">Config snippet</option>
              </select>
            </Field>
            <Field label="Name"><input className="input" value={newItem.name} onChange={(e) => setNewItem({ ...newItem, name: e.target.value })} required /></Field>
            <Field label="Description"><input className="input" value={newItem.description ?? ""} onChange={(e) => setNewItem({ ...newItem, description: e.target.value })} /></Field>
            {newItem.kind === "CONFIG" ? (
              <>
                <Field label="File path" hint="Relative to the server root, e.g. plugins/Essentials/config.yml"><input className="input font-mono" value={newItem.path ?? ""} onChange={(e) => setNewItem({ ...newItem, path: e.target.value })} required /></Field>
                <Field label="Contents"><textarea className="input h-32 font-mono text-xs" value={newItem.content ?? ""} onChange={(e) => setNewItem({ ...newItem, content: e.target.value })} /></Field>
              </>
            ) : (
              <>
                <Field label="Modrinth slug" hint="Preferred, resolved automatically for each version"><input className="input font-mono" value={newItem.modrinth ?? ""} onChange={(e) => setNewItem({ ...newItem, modrinth: e.target.value })} placeholder="e.g. simple-voice-chat" /></Field>
                <Field label="…or direct .jar URL (https)"><input className="input font-mono" value={newItem.url ?? ""} onChange={(e) => setNewItem({ ...newItem, url: e.target.value })} /></Field>
              </>
            )}
            <button className="btn-primary w-full" disabled={pending}>Add to library</button>
          </form>
        )}
      </Modal>
    </div>
  );
}
