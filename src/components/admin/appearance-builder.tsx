"use client";

import { useState, type CSSProperties } from "react";
import { DndContext, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy, arrayMove } from "@dnd-kit/sortable";
import { ChevronDown, Copy, Eye, EyeOff, ExternalLink, Plus, Save, Trash2, Undo2, X } from "lucide-react";
import { useDndSensors, SortableItem, DragHandle } from "@/components/dnd";
import { useAction } from "@/components/ui/use-action";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Field, Tabs } from "@/components/ui/primitives";
import { StorefrontSections } from "@/components/storefront/sections";
import { SimpleMarkdown } from "@/components/markdown";
import { saveAppearance } from "@/actions/admin/core";
import { SECTION_FIELDS, SECTION_LABELS, SECTION_TYPES, defaultSectionProps, type HomepageSection, type SectionProps, type SectionType } from "@/lib/sections";
import { CURRENCIES, formatMoney } from "@/lib/money";
import type { StoreData, StoreSettings } from "@/lib/store-types";
import { cn, uid } from "@/lib/utils";
import { LOCALIZED_FIELDS, type Lang } from "@/lib/i18n-dict";

const FIELD_LABELS: Record<keyof SectionProps, string> = {
  title: "Title", subtitle: "Subtitle", ctaText: "Primary button text", ctaHref: "Primary button link", secondaryText: "Secondary button text",
  secondaryHref: "Secondary button link", backgroundImage: "Background image URL", text: "Text", tone: "Tone", link: "Link (optional)", buttonText: "Button text", items: "FAQ items",
};

function SectionEditor({ section, onChange, arabic }: { section: HomepageSection; onChange: (p: SectionProps) => void; arabic?: boolean }) {
  const p = section.props;
  const fields = arabic ? SECTION_FIELDS[section.type].filter((k) => (LOCALIZED_FIELDS as readonly string[]).includes(k)) : SECTION_FIELDS[section.type];
  return (
    <div className="space-y-3 border-t border-white/5 px-3 pb-3 pt-3" dir={arabic ? "rtl" : undefined}>
      {arabic && <p className="text-xs text-zinc-500" dir="ltr">Arabic copy for visitors who pick عربي. Leave a field empty to use our default Arabic text.</p>}
      {fields.map((key) => {
        if (key === "items")
          return (
            <div key={key} className="space-y-2">
              <span className="label">{FIELD_LABELS[key]}</span>
              {(p.items ?? []).map((it, i) => (
                <div key={i} className="space-y-1 rounded-lg border border-white/10 p-2">
                  <div className="flex gap-1">
                    <input className="input !py-1 text-sm" value={it.q} placeholder="Question" onChange={(e) => onChange({ ...p, items: p.items!.map((x, j) => (j === i ? { ...x, q: e.target.value } : x)) })} aria-label="Question" />
                    <button className="btn-ghost btn-sm" onClick={() => onChange({ ...p, items: p.items!.filter((_, j) => j !== i) })} aria-label="Remove"><X className="h-3.5 w-3.5" /></button>
                  </div>
                  <textarea className="input min-h-14 !py-1 text-sm" value={it.a} placeholder="Answer" onChange={(e) => onChange({ ...p, items: p.items!.map((x, j) => (j === i ? { ...x, a: e.target.value } : x)) })} aria-label="Answer" />
                </div>
              ))}
              <button className="btn-ghost btn-sm" onClick={() => onChange({ ...p, items: [...(p.items ?? []), { q: "New question", a: "Answer" }] })}><Plus className="h-3.5 w-3.5" /> Add question</button>
            </div>
          );
        if (key === "tone")
          return (
            <Field key={key} label={FIELD_LABELS[key]}>
              <select className="input" value={p.tone ?? "info"} onChange={(e) => onChange({ ...p, tone: e.target.value as SectionProps["tone"] })}>
                <option value="info">Info (accent)</option>
                <option value="success">Success (brand)</option>
                <option value="warning">Warning (amber)</option>
              </select>
            </Field>
          );
        const long = key === "subtitle" || key === "text";
        return (
          <Field key={key} label={FIELD_LABELS[key]}>
            {long ? (
              <textarea className="input min-h-16 text-sm" value={(p[key] as string) ?? ""} onChange={(e) => onChange({ ...p, [key]: e.target.value })} />
            ) : (
              <input className="input text-sm" value={(p[key] as string) ?? ""} onChange={(e) => onChange({ ...p, [key]: e.target.value })} />
            )}
          </Field>
        );
      })}
    </div>
  );
}

function MoneyInput({ label, value, onChange, currency }: { label: string; value: number; onChange: (v: number) => void; currency: string }) {
  return (
    <Field label={`${label} (${currency})`}>
      <input className="input font-mono" type="number" step="0.5" min={0} value={value / 100} onChange={(e) => onChange(Math.round(Number(e.target.value) * 100))} />
    </Field>
  );
}

export function AppearanceBuilder({ data }: { data: StoreData }) {
  const confirm = useConfirm();
  const sensors = useDndSensors();
  const { run, pending } = useAction();
  const [draft, setDraft] = useState<StoreSettings>(data.settings);
  const [saved, setSaved] = useState<StoreSettings>(data.settings);
  const [tab, setTab] = useState<"layout" | "branding" | "pricing" | "topup">("layout");
  const [open, setOpen] = useState<string | null>(null);
  const [zoom, setZoom] = useState(0.7);
  const [editLang, setEditLang] = useState<Lang>("en");
  const arOf = (s: HomepageSection): SectionProps => (draft.homepageSectionsAr[s.id] ?? {}) as SectionProps;
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const set = <K extends keyof StoreSettings>(k: K, v: StoreSettings[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const sections = draft.homepageSections;
  const setSections = (s: HomepageSection[]) => set("homepageSections", s);

  function onEnd(e: DragEndEvent) {
    if (!e.over || e.active.id === e.over.id) return;
    setSections(arrayMove(sections, sections.findIndex((s) => s.id === e.active.id), sections.findIndex((s) => s.id === e.over!.id)));
  }

  async function publish() {
    const r = await run(
      () =>
        saveAppearance({
          ...draft,
          currency: draft.currency as (typeof CURRENCIES)[number],
          logoUrl: draft.logoUrl ?? "",
          faviconUrl: draft.faviconUrl ?? "",
          discordInviteUrl: draft.discordInviteUrl ?? "",
          homepageSections: draft.homepageSections.map((x) => ({ ...x, props: { ...x.props } })),
          homepageSectionsAr: Object.fromEntries(Object.entries(draft.homepageSectionsAr).filter(([id]) => draft.homepageSections.some((x) => x.id === id))),
        }),
      { refresh: true },
    );
    if (r.ok) setSaved(draft);
  }

  return (
    <div className="-mx-4 -my-6 grid h-[calc(100vh-57px)] lg:-mx-8 lg:grid-cols-[440px_1fr]">
      <div className="flex min-h-0 flex-col border-r border-white/10 bg-zinc-950">
        <div className="flex items-center justify-between gap-2 border-b border-white/10 p-4">
          <div>
            <h1 className="text-lg font-black text-white">Storefront builder</h1>
            <p className="text-xs text-zinc-500">{dirty ? "Unsaved changes — preview is live" : "All changes published"}</p>
          </div>
          <div className="flex gap-1">
            <button className="btn-ghost btn-sm" disabled={!dirty} onClick={() => setDraft(saved)} title="Discard changes"><Undo2 className="h-3.5 w-3.5" /></button>
            <button className="btn-primary btn-sm" disabled={!dirty || pending} onClick={publish}><Save className="h-3.5 w-3.5" /> Publish</button>
          </div>
        </div>
        <div className="p-3"><Tabs tabs={[{ id: "layout", label: "Layout" }, { id: "branding", label: "Branding" }, { id: "pricing", label: "Pricing" }, { id: "topup", label: "Top-up" }]} value={tab} onChange={setTab} /></div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6 scrollbar-thin">
          {tab === "layout" && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-zinc-500">Drag sections to reorder, toggle the eye to hide, click a section to edit its content inline.</p>
                <div className="flex shrink-0 rounded-lg border border-white/10 p-0.5 text-xs" role="group" aria-label="Content language">
                  {(["en", "ar"] as const).map((l) => (
                    <button key={l} className={cn("rounded-md px-2 py-1", editLang === l ? "bg-brand text-zinc-950" : "text-zinc-400")} onClick={() => setEditLang(l)}>{l === "en" ? "EN" : "عربي"}</button>
                  ))}
                </div>
              </div>
              <DndContext sensors={sensors} onDragEnd={onEnd}>
                <SortableContext items={sections.map((s) => s.id)} strategy={verticalListSortingStrategy}>
                  {sections.map((s) => (
                    <SortableItem key={s.id} id={s.id}>
                      {(h) => (
                        <div className={cn("rounded-xl border bg-zinc-900", open === s.id ? "border-brand/50" : "border-white/10", !s.visible && "opacity-60")}>
                          <div className="flex items-center gap-1 px-2 py-2">
                            <DragHandle {...h} />
                            <button className="flex flex-1 items-center gap-2 text-left text-sm font-semibold text-white" onClick={() => setOpen(open === s.id ? null : s.id)}>
                              {SECTION_LABELS[s.type]}
                              <ChevronDown className={cn("h-4 w-4 text-zinc-500 transition", open === s.id && "rotate-180")} />
                            </button>
                            <button className="rounded p-1 text-zinc-400 hover:text-white" onClick={() => setSections(sections.map((x) => (x.id === s.id ? { ...x, visible: !x.visible } : x)))} title={s.visible ? "Hide" : "Show"}>{s.visible ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}</button>
                            <button className="rounded p-1 text-zinc-400 hover:text-white" onClick={() => { const i = sections.findIndex((x) => x.id === s.id); const copy = { ...s, id: uid("sec"), props: structuredClone(s.props) }; setSections([...sections.slice(0, i + 1), copy, ...sections.slice(i + 1)]); }} title="Duplicate"><Copy className="h-4 w-4" /></button>
                            <button className="rounded p-1 text-zinc-400 hover:text-red-400" onClick={async () => { if (await confirm({ title: `Remove ${SECTION_LABELS[s.type]}?`, body: "The section disappears from the storefront once you publish.", confirmLabel: "Remove section" })) setSections(sections.filter((x) => x.id !== s.id)); }} title="Remove"><Trash2 className="h-4 w-4" /></button>
                          </div>
                          {open === s.id &&
                            (editLang === "ar" ? (
                              <SectionEditor arabic section={{ ...s, props: arOf(s) }} onChange={(props) => set("homepageSectionsAr", { ...draft.homepageSectionsAr, [s.id]: props as Record<string, unknown> })} />
                            ) : (
                              <SectionEditor section={s} onChange={(props) => setSections(sections.map((x) => (x.id === s.id ? { ...x, props } : x)))} />
                            ))}
                        </div>
                      )}
                    </SortableItem>
                  ))}
                </SortableContext>
              </DndContext>
              <div className="flex gap-2 pt-2">
                <select
                  className="input"
                  value=""
                  onChange={(e) => {
                    const type = e.target.value as SectionType;
                    if (!type) return;
                    const sec = { id: uid("sec"), type, visible: true, props: defaultSectionProps(type) };
                    setSections([...sections, sec]);
                    setOpen(sec.id);
                  }}
                  aria-label="Add section"
                >
                  <option value="">+ Add section…</option>
                  {SECTION_TYPES.map((t) => <option key={t} value={t}>{SECTION_LABELS[t]}</option>)}
                </select>
              </div>
            </div>
          )}
          {tab === "branding" && (
            <div className="space-y-4">
              <Field label="Brand name"><input className="input" value={draft.brandName} onChange={(e) => set("brandName", e.target.value)} /></Field>
              <Field label="Logo URL" hint="Square image, shown in the header and dashboards"><input className="input" value={draft.logoUrl ?? ""} onChange={(e) => set("logoUrl", e.target.value || null)} placeholder="https://… or /logo.png" /></Field>
              <Field label="Favicon URL"><input className="input" value={draft.faviconUrl ?? ""} onChange={(e) => set("faviconUrl", e.target.value || null)} placeholder="https://…/favicon.png" /></Field>
              <div className="grid grid-cols-2 gap-3">
                {(["primaryColor", "accentColor"] as const).map((k) => (
                  <Field key={k} label={k === "primaryColor" ? "Primary color" : "Accent color"}>
                    <div className="flex items-center gap-2">
                      <input type="color" className="h-10 w-12 cursor-pointer rounded-lg bg-transparent" value={draft[k]} onChange={(e) => set(k, e.target.value)} aria-label={k} />
                      <input className="input font-mono" value={draft[k]} onChange={(e) => set(k, e.target.value)} />
                    </div>
                  </Field>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                {[["#22c55e", "#6366f1"], ["#8a1538", "#d4af37"], ["#f97316", "#0ea5e9"], ["#a855f7", "#ec4899"], ["#06b6d4", "#facc15"]].map(([p, a]) => (
                  <button key={p} onClick={() => setDraft((d) => ({ ...d, primaryColor: p, accentColor: a }))} className="flex overflow-hidden rounded-lg border border-white/10" title={`${p} / ${a}`}>
                    <span className="h-7 w-7" style={{ background: p }} /><span className="h-7 w-7" style={{ background: a }} />
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-zinc-500">Tip: the second swatch is Qatar maroon & gold.</p>
              <Field label="Default currency" hint="Amounts are stored as-is; changing currency relabels prices, it does not convert them.">
                <select className="input" value={draft.currency} onChange={(e) => set("currency", e.target.value)}>
                  {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
                </select>
              </Field>
              <Field label="Custom domain suffix" hint="Customers claim subdomains like myserver.<suffix>"><input className="input font-mono" value={draft.domainSuffix} onChange={(e) => set("domainSuffix", e.target.value.toLowerCase())} /></Field>
              <Field label="Discord invite URL"><input className="input" value={draft.discordInviteUrl ?? ""} onChange={(e) => set("discordInviteUrl", e.target.value || null)} placeholder="https://discord.gg/…" /></Field>
            </div>
          )}
          {tab === "pricing" && (
            <div className="space-y-4">
              <p className="text-xs text-zinc-500">Custom configurator prices (per month) and slider limits. RAM is always capped by live capacity.</p>
              <div className="grid grid-cols-2 gap-3">
                <MoneyInput label="Per GB RAM" value={draft.priceRamGb} onChange={(v) => set("priceRamGb", v)} currency={draft.currency} />
                <MoneyInput label="Per vCPU core" value={draft.priceCpuCore} onChange={(v) => set("priceCpuCore", v)} currency={draft.currency} />
                <MoneyInput label="Per 10 GB NVMe" value={draft.priceStorage10Gb} onChange={(v) => set("priceStorage10Gb", v)} currency={draft.currency} />
                <MoneyInput label="Per MySQL DB" value={draft.priceDatabase} onChange={(v) => set("priceDatabase", v)} currency={draft.currency} />
                <MoneyInput label="Per backup slot" value={draft.priceBackupSlot} onChange={(v) => set("priceBackupSlot", v)} currency={draft.currency} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Max vCPU"><input className="input" type="number" min={1} value={draft.maxCpuCores} onChange={(e) => set("maxCpuCores", Number(e.target.value))} /></Field>
                <Field label="Max storage (GB)"><input className="input" type="number" min={10} value={draft.maxStorageGb} onChange={(e) => set("maxStorageGb", Number(e.target.value))} /></Field>
                <Field label="Max databases"><input className="input" type="number" min={0} value={draft.maxDatabases} onChange={(e) => set("maxDatabases", Number(e.target.value))} /></Field>
                <Field label="Max backup slots"><input className="input" type="number" min={0} value={draft.maxBackupSlots} onChange={(e) => set("maxBackupSlots", Number(e.target.value))} /></Field>
              </div>
            </div>
          )}
          {tab === "topup" && (
            <div className="space-y-4">
              <Field label="Payment / top-up instructions" hint="Shown in the Add Funds modal and Wallet page. Supports **bold**, `code`, [links](https://…) and - bullet lines.">
                <textarea className="input min-h-48 font-mono text-xs" value={draft.topUpInstructions} onChange={(e) => set("topUpInstructions", e.target.value)} />
              </Field>
              <MoneyInput label="Minimum top-up" value={draft.minTopUp} onChange={(v) => set("minTopUp", v)} currency={draft.currency} />
              <div className="rounded-xl border border-brand/30 bg-brand/5 p-4">
                <div className="mb-2 text-xs uppercase tracking-wide text-zinc-400">Preview · minimum {formatMoney(draft.minTopUp, draft.currency)}</div>
                <SimpleMarkdown text={draft.topUpInstructions} />
              </div>
            </div>
          )}
        </div>
      </div>
      <div className="flex min-h-0 flex-col bg-zinc-900/40">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-2 text-xs text-zinc-400">
          <span>Live preview</span>
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2">Zoom <input type="range" min={0.4} max={1} step={0.05} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} aria-label="Preview zoom" /></label>
            <a href="/" target="_blank" className="inline-flex items-center gap-1 hover:text-white">Open storefront <ExternalLink className="h-3 w-3" /></a>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-auto p-4 scrollbar-thin">
          <div
            className="mx-auto overflow-hidden rounded-2xl border border-white/10 bg-zinc-950 shadow-2xl"
            style={{ "--brand": draft.primaryColor, "--accent": draft.accentColor, zoom } as CSSProperties}
          >
            <div className="flex items-center justify-between border-b border-white/5 px-6 py-3">
              <span className="flex items-center gap-2 font-extrabold text-white">
                {draft.logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={draft.logoUrl} alt="" className="h-8 w-8 rounded-lg object-cover" />
                ) : (
                  <span className="h-8 w-8 rounded-lg bg-gradient-to-br from-brand to-accent" />
                )}
                {draft.brandName}
              </span>
              <span className="btn-primary btn-sm">Get started</span>
            </div>
            <div dir={editLang === "ar" ? "rtl" : "ltr"} lang={editLang}>
              <StorefrontSections {...data} settings={draft} lang={editLang} preview />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
