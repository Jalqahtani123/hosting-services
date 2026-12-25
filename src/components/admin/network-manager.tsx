"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { DndContext, closestCenter, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CheckCircle2, Loader2, Pencil, Plus, Save, Trash2, XCircle } from "lucide-react";
import { DragHandle, SortableItem, useDndSensors } from "@/components/dnd";
import { Drawer, Field, Modal, Tabs, Toggle } from "@/components/ui/primitives";
import { OptimisticToggle } from "@/components/ui/optimistic-toggle";
import { useAction } from "@/components/ui/use-action";
import { NetworkIcon, safeAccent } from "@/components/storefront/network-icons";
import { NetworkModeCard } from "@/components/storefront/network-showcase";
import { TimeAgo } from "@/components/time-ago";
import { checkNetworkSlug, createNetworkMode, deleteNetworkMode, reorderNetworkModes, setNetworkModeVisible, updateNetworkMode } from "@/actions/admin/network";
import { ACCENT_SWATCHES, EMPTY_MODE, NETWORK_ICON_LIST, networkModeSchema, slugProblem, type AdminNetworkMode, type NetworkModeInput } from "@/lib/network-modes";
import type { StoreNetworkMode } from "@/lib/store-types";
import { cn } from "@/lib/utils";

type CraftyOption = { id: string; name: string; port: number };

type FormState = {
  slug: string;
  nameEn: string;
  nameAr: string;
  categoryBadgeEn: string;
  categoryBadgeAr: string;
  descriptionEn: string;
  descriptionAr: string;
  accentColor: string;
  iconName: string;
  connectAddress: string;
  supportedVersions: string;
  pingSource: "CRAFTY" | "PING" | "MANUAL";
  craftyServerId: string;
  pingHost: string;
  pingPort: string;
  manualOnline: string;
  manualMax: string;
  manualIsOnline: boolean;
  isFeatured: boolean;
  isVisible: boolean;
};

function toForm(m?: AdminNetworkMode): FormState {
  if (!m) {
    const e = EMPTY_MODE;
    return { ...(e as unknown as FormState), craftyServerId: "", pingHost: "", pingPort: "", manualOnline: "0", manualMax: "100", manualIsOnline: true };
  }
  return {
    slug: m.slug, nameEn: m.nameEn, nameAr: m.nameAr, categoryBadgeEn: m.categoryBadgeEn, categoryBadgeAr: m.categoryBadgeAr, descriptionEn: m.descriptionEn, descriptionAr: m.descriptionAr,
    accentColor: m.accentColor, iconName: m.iconName, connectAddress: m.connectAddress, supportedVersions: m.supportedVersions,
    pingSource: (m.pingSource as FormState["pingSource"]) ?? "MANUAL", craftyServerId: m.craftyServerId ?? "", pingHost: m.pingHost ?? "", pingPort: m.pingPort ? String(m.pingPort) : "",
    manualOnline: String(m.cachedOnlinePlayers), manualMax: String(m.cachedMaxPlayers), manualIsOnline: m.cachedOnline, isFeatured: m.isFeatured, isVisible: m.isVisible,
  };
}

function toInput(f: FormState): NetworkModeInput {
  return {
    ...f,
    iconName: f.iconName as NetworkModeInput["iconName"],
    craftyServerId: f.pingSource === "CRAFTY" ? f.craftyServerId || null : null,
    pingHost: f.pingSource === "PING" ? f.pingHost.trim() || null : null,
    pingPort: f.pingSource === "PING" && f.pingPort ? Number(f.pingPort) : null,
    manualOnline: Number(f.manualOnline) || 0,
    manualMax: Number(f.manualMax) || 0,
  };
}

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32);

function ModeForm({ initial, editing, crafty, onSaved, onCancel }: { initial: AdminNetworkMode | undefined; editing: boolean; crafty: CraftyOption[]; onSaved: () => void; onCancel: () => void }) {
  const { run, pending } = useAction();
  const [f, setF] = useState<FormState>(() => toForm(initial));
  const [slugTouched, setSlugTouched] = useState(editing);
  const [slugState, setSlugState] = useState<{ s: "idle" | "checking" | "ok" | "bad"; reason?: string }>({ s: "idle" });
  const [previewLang, setPreviewLang] = useState<"en" | "ar">("en");
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((x) => ({ ...x, [k]: v }));

  useEffect(() => {
    if (!f.slug) return setSlugState({ s: "idle" });
    const local = slugProblem(f.slug);
    if (local) return setSlugState({ s: "bad", reason: local });
    setSlugState({ s: "checking" });
    const t = setTimeout(async () => {
      try {
        const r = await checkNetworkSlug(f.slug, initial?.id);
        setSlugState(r.available ? { s: "ok" } : { s: "bad", reason: r.reason });
      } catch {
        setSlugState({ s: "bad", reason: "Could not check" });
      }
    }, 350);
    return () => clearTimeout(t);
  }, [f.slug, initial?.id]);

  const parsed = networkModeSchema.safeParse(toInput(f));
  const problem = !parsed.success ? parsed.error.issues[0].message : slugState.s === "bad" ? slugState.reason ?? "Invalid slug" : slugState.s === "checking" ? "Checking slug…" : null;

  const preview: StoreNetworkMode = {
    id: "preview",
    slug: f.slug || "preview",
    nameEn: f.nameEn || "Mode name",
    nameAr: f.nameAr,
    categoryBadgeEn: f.categoryBadgeEn || "Category",
    categoryBadgeAr: f.categoryBadgeAr,
    descriptionEn: f.descriptionEn || "Describe the game mode in a sentence or two.",
    descriptionAr: f.descriptionAr,
    accentColor: safeAccent(f.accentColor),
    iconName: f.iconName,
    connectAddress: f.connectAddress || "play.driftpvp.fun",
    supportedVersions: f.supportedVersions,
    onlinePlayers: f.pingSource === "MANUAL" ? Number(f.manualOnline) || 0 : initial?.cachedOnlinePlayers ?? 0,
    maxPlayers: f.pingSource === "MANUAL" ? Number(f.manualMax) || 0 : initial?.cachedMaxPlayers ?? 100,
    online: f.pingSource === "MANUAL" ? f.manualIsOnline : initial?.cachedOnline ?? true,
    isFeatured: f.isFeatured,
  };

  async function save() {
    const input = toInput(f);
    const r = await run(() => (editing && initial ? updateNetworkMode(initial.id, input) : createNetworkMode(input)));
    if (r.ok) onSaved();
  }

  const ownerNote = crafty.length === 0 ? "No owner Crafty servers found (only servers on ports below the customer pool can be linked)." : null;
  const craftyMissing = f.craftyServerId && !crafty.some((c) => c.id === f.craftyServerId);

  return (
    <div className="space-y-5" data-testid="network-form">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name (English)"><input className="input" value={f.nameEn} maxLength={40} data-testid="mode-name-en" onChange={(e) => { set("nameEn", e.target.value); if (!slugTouched) set("slug", slugify(e.target.value)); }} /></Field>
        <Field label="الاسم (عربي)"><input className="input" dir="rtl" value={f.nameAr} maxLength={40} data-testid="mode-name-ar" onChange={(e) => set("nameAr", e.target.value)} /></Field>
      </div>
      <Field label="Slug" hint="Lowercase letters, numbers and dashes. Used in the card's test id and URLs.">
        <div className="flex items-center gap-2">
          <input className="input font-mono" value={f.slug} maxLength={32} data-testid="mode-slug" onChange={(e) => { setSlugTouched(true); set("slug", e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "")); }} />
          <span className="inline-flex w-28 shrink-0 items-center gap-1 text-xs" data-testid="mode-slug-status" data-state={slugState.s}>
            {slugState.s === "checking" && <><Loader2 className="h-3.5 w-3.5 animate-spin text-text-secondary" /> Checking</>}
            {slugState.s === "ok" && <span className="inline-flex items-center gap-1 font-semibold text-text-primary"><CheckCircle2 className="h-3.5 w-3.5" /> Available</span>}
            {slugState.s === "bad" && <span className="inline-flex items-center gap-1 font-semibold text-status-offline" title={slugState.reason}><XCircle className="h-3.5 w-3.5" /> {slugState.reason === "Already used" ? "Taken" : "Invalid"}</span>}
          </span>
        </div>
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Category badge (English)"><input className="input" value={f.categoryBadgeEn} maxLength={24} placeholder="Core · Proxy" onChange={(e) => set("categoryBadgeEn", e.target.value)} /></Field>
        <Field label="شارة الفئة (عربي)"><input className="input" dir="rtl" value={f.categoryBadgeAr} maxLength={24} onChange={(e) => set("categoryBadgeAr", e.target.value)} /></Field>
        <Field label="Description (English)"><textarea className="input min-h-20" value={f.descriptionEn} maxLength={240} onChange={(e) => set("descriptionEn", e.target.value)} /></Field>
        <Field label="الوصف (عربي)"><textarea className="input min-h-20" dir="rtl" value={f.descriptionAr} maxLength={240} onChange={(e) => set("descriptionAr", e.target.value)} /></Field>
      </div>

      <Field label="Accent color">
        <div className="flex flex-wrap items-center gap-2">
          {ACCENT_SWATCHES.map((c) => (
            <button key={c} type="button" aria-label={c} onClick={() => set("accentColor", c)} className={cn("h-7 w-7 rounded-full border-2 transition", f.accentColor.toLowerCase() === c ? "border-border-strong" : "border-transparent")} style={{ background: c }} />
          ))}
          <input className="input w-28 font-mono" value={f.accentColor} maxLength={7} onChange={(e) => set("accentColor", e.target.value)} aria-label="Accent hex" data-testid="mode-accent" />
          <input type="color" className="h-9 w-9 cursor-pointer rounded border border-border-subtle bg-transparent" value={safeAccent(f.accentColor)} onChange={(e) => set("accentColor", e.target.value)} aria-label="Pick color" />
        </div>
      </Field>

      <Field label="Icon">
        <div className="grid grid-cols-5 gap-2 sm:grid-cols-10">
          {NETWORK_ICON_LIST.map((n) => (
            <button key={n} type="button" title={n} aria-label={n} aria-pressed={f.iconName === n} onClick={() => set("iconName", n)} className={cn("flex h-10 items-center justify-center rounded-lg border transition", f.iconName === n ? "border-border-strong bg-bg-elevated text-text-primary" : "border-border-subtle text-text-secondary hover:text-text-primary")}>
              <NetworkIcon name={n} className="h-5 w-5" />
            </button>
          ))}
        </div>
      </Field>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Connect address"><input className="input font-mono" dir="ltr" value={f.connectAddress} onChange={(e) => set("connectAddress", e.target.value)} data-testid="mode-address" /></Field>
        <Field label="Supported versions"><input className="input" dir="ltr" value={f.supportedVersions} maxLength={40} onChange={(e) => set("supportedVersions", e.target.value)} /></Field>
      </div>

      <div className="rounded-xl border border-border-subtle p-4">
        <span className="label">Live player count source</span>
        <Tabs
          tabs={[
            { id: "CRAFTY" as const, label: "Link owner Crafty server" },
            { id: "PING" as const, label: "Ping host:port" },
            { id: "MANUAL" as const, label: "Manual" },
          ]}
          value={f.pingSource}
          onChange={(v) => set("pingSource", v)}
        />
        <div className="mt-3">
          {f.pingSource === "CRAFTY" && (
            <Field label="Crafty server" hint={ownerNote ?? "Owner servers only, customer servers (port in the customer pool) are never listed."}>
              <select className="input" value={f.craftyServerId} onChange={(e) => set("craftyServerId", e.target.value)} data-testid="mode-crafty">
                <option value="">Select a server…</option>
                {craftyMissing && <option value={f.craftyServerId}>(currently linked, not found)</option>}
                {crafty.map((c) => <option key={c.id} value={c.id}>{c.name} (:{c.port})</option>)}
              </select>
            </Field>
          )}
          {f.pingSource === "PING" && (
            <div className="grid gap-3 sm:grid-cols-[1fr_140px]">
              <Field label="Host"><input className="input font-mono" dir="ltr" value={f.pingHost} placeholder="play.driftpvp.fun" onChange={(e) => set("pingHost", e.target.value)} data-testid="mode-ping-host" /></Field>
              <Field label="Port"><input className="input font-mono" dir="ltr" inputMode="numeric" value={f.pingPort} placeholder="25565" onChange={(e) => set("pingPort", e.target.value.replace(/\D/g, "").slice(0, 5))} data-testid="mode-ping-port" /></Field>
              <p className="text-xs text-text-secondary sm:col-span-2">The panel pings with Minecraft Server List Ping every ~30 s (1.5 s timeout). Unreachable = shown as Maintenance.</p>
            </div>
          )}
          {f.pingSource === "MANUAL" && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Field label="Online players"><input className="input tabular-nums" type="number" min={0} value={f.manualOnline} onChange={(e) => set("manualOnline", e.target.value)} data-testid="mode-manual-online" /></Field>
              <Field label="Max players"><input className="input tabular-nums" type="number" min={0} value={f.manualMax} onChange={(e) => set("manualMax", e.target.value)} data-testid="mode-manual-max" /></Field>
              <div className="col-span-2 flex items-end sm:col-span-1"><Toggle checked={f.manualIsOnline} onChange={(v) => set("manualIsOnline", v)} label="Shown as online" /></div>
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-6">
        <Toggle checked={f.isFeatured} onChange={(v) => set("isFeatured", v)} label="Featured" />
        <Toggle checked={f.isVisible} onChange={(v) => set("isVisible", v)} label="Visible on storefront" />
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between">
          <span className="label !mb-0">Live preview</span>
          <div className="inline-flex rounded-lg border border-border-subtle p-0.5 text-xs">
            {(["en", "ar"] as const).map((l) => (
              <button key={l} type="button" onClick={() => setPreviewLang(l)} className={cn("rounded-lg px-2.5 py-1 font-semibold", previewLang === l ? "bg-accent-primary text-accent-text" : "text-text-secondary")}>{l === "en" ? "EN" : "عربي"}</button>
            ))}
          </div>
        </div>
        <div dir={previewLang === "ar" ? "rtl" : "ltr"} className="max-w-sm">
          <div className="card overflow-hidden"><NetworkModeCard mode={preview} lang={previewLang} preview /></div>
        </div>
      </div>

      <div className="sticky bottom-0 -mx-1 flex flex-wrap items-center justify-end gap-2 border-t border-border-subtle bg-bg-surface px-1 py-3">
        {problem && <span className="me-auto text-xs text-status-pending">{problem}</span>}
        <button type="button" className="btn-ghost" onClick={onCancel}>Cancel</button>
        <button type="button" className="btn-primary" disabled={pending || !!problem} onClick={save} data-testid="mode-save">
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} {editing ? "Save changes" : "Add mode"}
        </button>
      </div>
    </div>
  );
}

export function NetworkManager({ initial, crafty }: { initial: AdminNetworkMode[]; crafty: CraftyOption[] }) {
  const { run } = useAction();
  const sensors = useDndSensors();
  const [modes, setModes] = useState(initial);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<AdminNetworkMode | null>(null);
  const [deleting, setDeleting] = useState<AdminNetworkMode | null>(null);
  const dragging = useRef(false);
  useEffect(() => {
    if (!dragging.current) setModes(initial);
  }, [initial]);

  const ids = useMemo(() => modes.map((m) => m.id), [modes]);

  async function onDragEnd(e: DragEndEvent) {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(String(over.id));
    if (from < 0 || to < 0) return;
    const next = arrayMove(modes, from, to);
    const previous = modes;
    setModes(next);
    dragging.current = true;
    const r = await run(() => reorderNetworkModes(next.map((m) => m.id)));
    dragging.current = false;
    if (!r.ok) setModes(previous);
  }

  return (
    <div className="space-y-5" data-testid="network-manager">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-72">
          <h1 className="display text-2xl">Network showcase</h1>
          <p className="max-w-2xl text-sm text-text-secondary">The live game modes shown on the homepage and /servers. Drag to reorder, the order saves as soon as you drop. Online counts refresh about every 30 seconds.</p>
        </div>
        <button className="btn-primary shrink-0" onClick={() => setAdding(true)} data-testid="add-network-mode"><Plus className="h-4 w-4" /> Add server / game mode</button>
      </div>

      {modes.length === 0 ? (
        <div className="card card-pad text-center text-text-secondary">No modes yet, add your first game mode.</div>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={ids} strategy={verticalListSortingStrategy}>
            <div className="space-y-2">
              {modes.map((m) => {
                return (
                  <SortableItem key={m.id} id={m.id}>
                    {(h) => (
                      <div className={cn("card flex flex-wrap items-center gap-3 p-3 sm:flex-nowrap", !m.isVisible && "opacity-60")} data-testid={`network-row-${m.slug}`}>
                        <DragHandle {...h} />
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-bg-elevated text-accent-fg"><NetworkIcon name={m.iconName} className="h-5 w-5" /></span>
                        <div className="min-w-0 flex-1 basis-40">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate font-semibold text-text-primary">{m.nameEn}</span>
                            <span className="truncate text-sm text-text-secondary" dir="rtl">{m.nameAr}</span>
                            {m.isFeatured && <span className="badge bg-bg-elevated text-text-primary">Featured</span>}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 text-xs text-text-secondary">
                            <code>{m.slug}</code>
                            <span className="inline-flex items-center gap-1.5 tabular-nums"><span className={cn("h-2 w-2 rounded-full", m.cachedOnline ? "bg-status-online" : "bg-bg-elevated")} />{m.cachedOnline ? `${m.cachedOnlinePlayers} / ${m.cachedMaxPlayers}` : "Maintenance"}</span>
                            <span>{m.pingSource === "CRAFTY" ? "Crafty" : m.pingSource === "PING" ? `Ping ${m.pingHost}:${m.pingPort}` : "Manual"}</span>
                            {m.lastPingedAt && <span>pinged <TimeAgo date={m.lastPingedAt} /></span>}
                          </div>
                        </div>
                        <OptimisticToggle checked={m.isVisible} action={(v) => setNetworkModeVisible(m.id, v)} label={<span className="text-xs">Visible</span>} />
                        <button className="btn-ghost btn-sm" onClick={() => setEditing(m)} data-testid={`network-edit-${m.slug}`}><Pencil className="h-3.5 w-3.5" /> Edit</button>
                        <button className="btn-ghost btn-sm text-status-offline" onClick={() => setDeleting(m)} aria-label={`Delete ${m.nameEn}`} data-testid={`network-delete-${m.slug}`}><Trash2 className="h-3.5 w-3.5" /></button>
                      </div>
                    )}
                  </SortableItem>
                );
              })}
            </div>
          </SortableContext>
        </DndContext>
      )}

      <Modal open={adding} onClose={() => setAdding(false)} title="Add server / game mode" wide>
        {adding && <ModeForm initial={undefined} editing={false} crafty={crafty} onSaved={() => setAdding(false)} onCancel={() => setAdding(false)} />}
      </Modal>

      <Drawer open={!!editing} onClose={() => setEditing(null)} title={`Edit mode${editing ? `, ${editing.nameEn}` : ""}`}>
        {editing && <ModeForm key={editing.id} initial={editing} editing crafty={crafty} onSaved={() => setEditing(null)} onCancel={() => setEditing(null)} />}
      </Drawer>

      <Modal open={!!deleting} onClose={() => setDeleting(null)} title="Delete this mode?">
        {deleting && (
          <div className="space-y-4">
            <p className="text-sm text-text-secondary">“{deleting.nameEn}” will be removed from the storefront and /servers. This can&apos;t be undone.</p>
            <div className="flex justify-end gap-2">
              <button className="btn-ghost" onClick={() => setDeleting(null)}>Cancel</button>
              <button
                className="btn-danger"
                data-testid="confirm-delete-mode"
                onClick={async () => {
                  const r = await run(() => deleteNetworkMode(deleting.id));
                  if (r.ok) {
                    setModes((x) => x.filter((m) => m.id !== deleting.id));
                    setDeleting(null);
                  }
                }}
              >
                <Trash2 className="h-4 w-4" /> Delete
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
