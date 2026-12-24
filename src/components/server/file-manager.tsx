"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { DndContext, DragOverlay, pointerWithin, type DragEndEvent, type DragStartEvent } from "@dnd-kit/core";
import { SortableContext, horizontalListSortingStrategy } from "@dnd-kit/sortable";
import { Camera, ChevronRight, Download, File, FilePlus, Folder, FolderPlus, FolderOpen, Home, Loader2, Pencil, RefreshCw, Save, Star, Trash2, Upload, UploadCloud, X } from "lucide-react";
import { useDndSensors, Draggable, Droppable, DragHandle, MoveButtons, SortableItem } from "@/components/dnd";
import { useToast } from "@/components/ui/toast";
import { Modal, Toggle } from "@/components/ui/primitives";
import { useConfirm, usePrompt } from "@/components/ui/confirm-dialog";
import { CodeEditor } from "./code-editor";
import { backupCreate, createFolder, deleteFiles, listFiles, readFile, renameFile, writeFile } from "@/actions/server";
import { MAX_PINS, defaultPins, isPinned, parseStoredPins, pinsKey, togglePin } from "@/lib/pins";
import { snapshotName } from "@/lib/snapshot-name";
import { collectDroppedFiles, type DroppedFile } from "@/lib/drop-entries";
import { moveByOffset, reorder } from "@/lib/dnd-helpers";
import { BATCH_MAX_BYTES, CHUNK_THRESHOLD_BYTES } from "@/lib/upload-rules";
import { uploadChunked, uploadWithProgress } from "@/lib/upload-client";
import type { FileEntry } from "@/lib/files";
import { cn, dateTime, formatBytes } from "@/lib/utils";

const EDITABLE = /\.(ya?ml|json|properties|txt|toml|cfg|conf|log|sk|ini|mcmeta|md)$/i;

function join(dir: string, name: string) {
  return (dir === "/" ? "" : dir) + "/" + name;
}
function parent(p: string) {
  const i = p.lastIndexOf("/");
  return i <= 0 ? "/" : p.slice(0, i);
}

export function FileManager({ serverId, snapshotBlocked = null, backupsFull = false }: { serverId: string; /** why Snapshot is unavailable (no permission, no backup slots), or null */ snapshotBlocked?: string | null; backupsFull?: boolean }) {
  const toast = useToast();
  const confirm = useConfirm();
  const prompt = usePrompt();
  const sensors = useDndSensors();
  const [dir, setDir] = useState("/");
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [dragOver, setDragOver] = useState(false);
  const [uploads, setUploads] = useState<{ id: number; name: string; progress: number; error?: string }[]>([]);
  const uploadId = useRef(0);
  /** .zip files that were uploaded without auto-extract: one click unpacks them */
  const [extractable, setExtractable] = useState<string[]>([]);
  const [extracting, setExtracting] = useState<string | null>(null);
  const [extract, setExtract] = useState(true);
  const [editor, setEditor] = useState<{ path: string; content: string; original: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [dragging, setDragging] = useState<FileEntry | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [snapshotting, setSnapshotting] = useState(false);
  // Pinned folders: null until the customer pins or unpins something, then the defaults (only folders that exist) apply.
  const [stored, setStored] = useState<string[] | null>(null);
  const [rootDirs, setRootDirs] = useState<string[]>([]);
  const pins = stored ?? defaultPins(rootDirs);

  const load = useCallback(
    async (d = dir) => {
      setLoading(true);
      const res = await listFiles(serverId, d);
      setLoading(false);
      if (res.ok) {
        setEntries(res.data ?? []);
        if (d === "/") setRootDirs((res.data ?? []).filter((e) => e.isDir).map((e) => e.name));
        setSelected(new Set());
      } else {
        toast("error", res.error);
        if (d !== "/") setDir("/");
      }
    },
    [dir, serverId, toast],
  );

  useEffect(() => {
    void load(dir);
  }, [dir]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    try {
      setStored(parseStoredPins(window.localStorage.getItem(pinsKey(serverId))));
    } catch {
      setStored(null); // storage blocked (private mode): pins just last for this visit
    }
  }, [serverId]);

  function savePins(next: string[]) {
    setStored(next);
    try {
      window.localStorage.setItem(pinsKey(serverId), JSON.stringify(next));
    } catch {
      /* storage blocked: the pins still work until the page is closed */
    }
  }

  function togglePinHere() {
    const r = togglePin(pins, dir);
    if (r.reason === "invalid") return toast("error", "Open a folder first, the top level can't be pinned");
    if (r.reason === "full") return toast("error", `You can pin up to ${MAX_PINS} folders, unpin one first`);
    savePins(r.pins);
  }

  async function snapshot() {
    // With every slot used, a new backup replaces the oldest unlocked one: say so before doing it.
    if (backupsFull && !(await confirm({ title: "Replace your oldest backup?", body: "All your backup slots are in use. Taking this snapshot deletes the oldest backup that is not locked. Lock the ones you want to keep in Backups.", confirmLabel: "Take snapshot" }))) return;
    setSnapshotting(true);
    const name = snapshotName();
    const res = await backupCreate(serverId, name);
    setSnapshotting(false);
    if (res.ok) toast("success", `Snapshot saved as “${name}”`);
    else toast("error", res.error);
  }

  async function uploadFiles(items: DroppedFile[]) {
    if (!items.length) return;
    const base = `/api/servers/${serverId}/files/upload`;
    const first = items[0].path?.split("/")[0] ?? items[0].file.name;
    const label = items.length === 1 ? first : items.some((i) => i.path) ? `${first} (${items.length} files)` : `${items.length} files`;
    const id = ++uploadId.current;
    const zips = extract ? [] : items.filter((i) => i.file.name.toLowerCase().endsWith(".zip")).map((i) => join(dir, i.path ?? i.file.name));
    const totalBytes = Math.max(1, items.reduce((n, i) => n + i.file.size, 0));
    let doneBytes = 0;
    const setProgress = (sent: number) => setUploads((u) => u.map((x) => (x.id === id ? { ...x, progress: Math.min(1, (doneBytes + sent) / totalBytes) } : x)));
    setUploads((u) => [...u, { id, name: label, progress: 0 }]);
    const replaced: string[] = [];
    const fail = (error: string) => {
      setUploads((u) => u.map((x) => (x.id === id ? { ...x, error } : x)));
      toast("error", `${label}: ${error}`);
      void load();
    };

    // Big files go in 8 MB pieces (a proxy rejects one huge request); small ones share a request.
    const big = items.filter((i) => i.file.size > CHUNK_THRESHOLD_BYTES);
    const batches: DroppedFile[][] = [];
    let cur: DroppedFile[] = [];
    let curBytes = 0;
    for (const it of items.filter((i) => i.file.size <= CHUNK_THRESHOLD_BYTES)) {
      if (cur.length && curBytes + it.file.size > BATCH_MAX_BYTES) {
        batches.push(cur);
        cur = [];
        curBytes = 0;
      }
      cur.push(it);
      curBytes += it.file.size;
    }
    if (cur.length) batches.push(cur);

    for (const batch of batches) {
      const form = new FormData();
      form.append("dir", dir);
      form.append("extract", String(extract));
      for (const it of batch) {
        form.append("files", it.file);
        form.append("paths", it.path ?? "");
      }
      const bytes = batch.reduce((n, i) => n + i.file.size, 0);
      const r = await uploadWithProgress(`${base}`, form, (pct) => setProgress((pct / 100) * bytes));
      if (!r.ok) return fail(r.error ?? "Upload failed");
      replaced.push(...(r.overwritten ?? []));
      doneBytes += bytes;
      setProgress(0);
    }
    for (const it of big) {
      const r = await uploadChunked(base, it.file, { dir, extract, path: it.path ?? undefined }, (f) => setProgress(f * it.file.size));
      if (!r.ok) return fail(r.error ?? "Upload failed");
      replaced.push(...(r.overwritten ?? []));
      doneBytes += it.file.size;
      setProgress(0);
    }
    setUploads((u) => u.filter((x) => x.id !== id));
    toast("success", replaced.length ? `Uploaded ${label}. Replaced ${replaced.map((p) => p.split("/").pop()).join(", ")}` : `Uploaded ${label}`);
    if (zips.length) setExtractable((z) => [...new Set([...z, ...zips])]);
    void load();
  }

  async function dropped(dt: DataTransfer) {
    const { files, truncated } = await collectDroppedFiles(dt);
    if (truncated) toast("error", "That is a lot of files, only the first 5000 were uploaded");
    void uploadFiles(files);
  }

  async function extractZip(file: string) {
    setExtracting(file);
    const res = await fetch(`/api/servers/${serverId}/files/extract`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path: file, deleteZip: true }) }).catch(() => null);
    setExtracting(null);
    const body = res ? ((await res.json().catch(() => ({}))) as { error?: string; count?: number }) : {};
    if (res?.ok) {
      toast("success", `Extracted ${body.count ?? 0} files from ${file.slice(file.lastIndexOf("/") + 1)}`);
      setExtractable((z) => z.filter((x) => x !== file));
      void load();
    } else toast("error", body.error ?? "Could not extract that .zip");
  }

  async function open(entry: FileEntry) {
    if (entry.isDir) return setDir(entry.path);
    if (!EDITABLE.test(entry.name)) return;
    const res = await readFile(serverId, entry.path);
    if (res.ok) setEditor({ path: entry.path, content: res.data ?? "", original: res.data ?? "" });
    else toast("error", res.error);
  }

  async function save() {
    if (!editor) return;
    setSaving(true);
    const res = await writeFile(serverId, editor.path, editor.content);
    setSaving(false);
    if (res.ok) {
      toast("success", "Saved");
      setEditor({ ...editor, original: editor.content });
    } else toast("error", res.error);
  }

  async function act(fn: () => Promise<{ ok: boolean; error?: string; message?: string }>) {
    const r = await fn();
    if (r.ok) {
      if (r.message) toast("success", r.message);
      void load();
    } else toast("error", r.error ?? "Failed");
  }

  function onDragStart(e: DragStartEvent) {
    setDragging(entries.find((x) => x.path === String(e.active.id).slice(5)) ?? null);
  }

  async function onDragEnd(e: DragEndEvent) {
    setDragging(null);
    if (!e.over) return;
    if (String(e.active.id).startsWith("pin:")) {
      if (String(e.over.id).startsWith("pin:")) savePins(reorder(pins, pins.indexOf(String(e.active.id).slice(4)), pins.indexOf(String(e.over.id).slice(4))));
      return;
    }
    if (!String(e.active.id).startsWith("item:")) return;
    const from = String(e.active.id).slice(5);
    const target = String(e.over.id).slice(4);
    if (target === from || target === parent(from) || target.startsWith(from + "/")) return;
    const name = from.slice(from.lastIndexOf("/") + 1);
    await act(() => renameFile(serverId, from, join(target, name)));
  }

  const crumbs = dir === "/" ? [] : dir.split("/").filter(Boolean);
  const allChecked = entries.length > 0 && selected.size === entries.length;

  return (
    <DndContext sensors={sensors} collisionDetection={pointerWithin} onDragStart={onDragStart} onDragEnd={onDragEnd}>
      <div
        className={cn("card relative overflow-hidden", dragOver && "ring-2 ring-accent-primary/60")}
        data-testid="file-dropzone"
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes("Files")) {
            e.preventDefault();
            setDragOver(true);
          }
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOver(false);
        }}
        onDrop={(e) => {
          if (!e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          setDragOver(false);
          void dropped(e.dataTransfer);
        }}
      >
        {dragOver && (
          <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-1 bg-bg-canvas/95 text-text-primary" role="status" data-testid="file-drop-overlay">
            <div className="m-3 flex h-[calc(100%-1.5rem)] w-[calc(100%-1.5rem)] flex-col items-center justify-center rounded-xl border-2 border-dashed border-border-strong bg-bg-elevated">
              <UploadCloud className="h-12 w-12" />
              <div className="mt-2 px-3 text-center font-semibold">Drop files or whole folders into {dir}</div>
              <div className="mt-1 px-3 text-center text-xs text-text-primary">.jar plugins and mods, .zip worlds, folders keep their structure</div>
            </div>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 border-b border-border-subtle p-3">
          <nav className="flex flex-1 flex-wrap items-center gap-1 text-sm" aria-label="Breadcrumb">
            <Droppable id="dir:/" className="rounded-lg">
              <button onClick={() => setDir("/")} className="flex items-center gap-1 rounded-lg px-2 py-1 text-text-secondary hover:bg-bg-elevated"><Home className="h-4 w-4" /> root</button>
            </Droppable>
            {crumbs.map((c, i) => {
              const p = "/" + crumbs.slice(0, i + 1).join("/");
              return (
                <span key={p} className="flex items-center gap-1">
                  <ChevronRight className="h-3.5 w-3.5 text-text-muted" />
                  <Droppable id={`dir:${p}`} className="rounded-lg">
                    <button onClick={() => setDir(p)} className="rounded-lg px-2 py-1 text-text-secondary hover:bg-bg-elevated">{c}</button>
                  </Droppable>
                </span>
              );
            })}
          </nav>
          <div className="flex flex-wrap gap-1.5">
            <button className="btn-ghost btn-sm" onClick={() => load()} title="Refresh"><RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} /></button>
            <button className="btn-ghost btn-sm" onClick={async () => { const n = await prompt({ title: "New folder", label: "Folder name", confirmLabel: "Create folder" }); if (n) await act(() => createFolder(serverId, dir, n)); }}><FolderPlus className="h-3.5 w-3.5" /> Folder</button>
            <button className="btn-ghost btn-sm" onClick={async () => { const n = await prompt({ title: "New file", label: "File name", placeholder: "config.yml", confirmLabel: "Create file" }); if (n) { await act(() => writeFile(serverId, join(dir, n), "")); setEditor({ path: join(dir, n), content: "", original: "" }); } }}><FilePlus className="h-3.5 w-3.5" /> File</button>
            <button className="btn-primary btn-sm" onClick={() => fileInput.current?.click()}><Upload className="h-3.5 w-3.5" /> Upload</button>
            <input ref={fileInput} type="file" multiple hidden onChange={(e) => { void uploadFiles(Array.from(e.target.files ?? []).map((file) => ({ file, path: null }))); e.target.value = ""; }} />
            {selected.size > 0 && (
              <button className="btn-danger btn-sm" onClick={async () => (await confirm({ title: `Delete ${selected.size} item(s)?`, body: "Deleted files cannot be recovered unless you have a backup.", confirmLabel: "Delete" })) && act(() => deleteFiles(serverId, [...selected]))}>
                <Trash2 className="h-3.5 w-3.5" /> Delete ({selected.size})
              </button>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-b border-border-subtle px-3 py-2 text-xs" data-testid="pinned-row">
          <button
            onClick={togglePinHere}
            disabled={dir === "/"}
            aria-pressed={isPinned(pins, dir)}
            title={dir === "/" ? "Open a folder to pin it" : isPinned(pins, dir) ? "Unpin this folder" : "Pin this folder"}
            className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-md border px-2.5 sm:min-h-8 disabled:opacity-40", isPinned(pins, dir) ? "border-status-pending/40 bg-status-pending/10 text-status-pending" : "border-border-subtle text-text-secondary hover:bg-bg-elevated")}
          >
            <Star className={cn("h-3.5 w-3.5", isPinned(pins, dir) && "fill-current")} /> {isPinned(pins, dir) ? "Pinned" : "Pin folder"}
          </button>
          {pins.length === 0 && <span className="text-text-secondary">Pinned folders show up here</span>}
          <SortableContext items={pins.map((p) => `pin:${p}`)} strategy={horizontalListSortingStrategy}>
            {pins.map((p) => (
              <SortableItem key={p} id={`pin:${p}`} className="inline-flex">
                {(h) => (
                  <span className={cn("inline-flex min-h-11 items-center rounded-md sm:min-h-8", dir === p ? "bg-bg-elevated text-accent-primary" : "bg-bg-elevated text-text-secondary")}>
                    <DragHandle {...h} className="max-sm:hidden" />
                    <button onClick={() => setDir(p)} className="max-w-[9rem] truncate rounded-s-md px-2.5 py-1 font-mono hover:bg-bg-elevated" title={p}>{p}</button>
                    <button onClick={() => savePins(pins.filter((x) => x !== p))} className="rounded-e-md px-2 py-1 text-text-secondary hover:bg-bg-elevated hover:text-text-primary" aria-label={`Unpin ${p}`} title="Unpin"><X className="h-3 w-3" /></button>
                    <MoveButtons axis="horizontal" label={p} canBack={pins.indexOf(p) > 0} canForward={pins.indexOf(p) < pins.length - 1} onBack={() => savePins(moveByOffset(pins, p, -1))} onForward={() => savePins(moveByOffset(pins, p, 1))} className="ms-1" />
                  </span>
                )}
              </SortableItem>
            ))}
          </SortableContext>
          <span className="ms-auto"><Toggle checked={extract} onChange={setExtract} label={<span className="text-xs">Auto-extract .zip uploads</span>} /></span>
        </div>
        {uploads.map((u) => (
          <div key={u.id} className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border-subtle px-4 py-2 text-xs", u.error && "bg-status-offline/5")} role="progressbar" aria-label={`${u.error ? "Failed" : "Uploading"} ${u.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(u.progress * 100)} data-testid="upload-row" data-state={u.error ? "error" : "uploading"}>
            {u.error ? <X className="h-3.5 w-3.5 text-status-offline" /> : <Loader2 className="h-3.5 w-3.5 animate-spin text-text-primary motion-reduce:animate-none" />}
            <span className="min-w-0 flex-1 truncate sm:flex-none sm:max-w-[40%]">{u.error ? "Failed" : "Uploading"} {u.name}</span>
            {u.error ? (
              <>
                <span className="min-w-0 flex-1 text-status-offline">{u.error}</span>
                <button className="btn-ghost btn-sm min-h-11 sm:min-h-0" onClick={() => setUploads((x) => x.filter((y) => y.id !== u.id))} aria-label={`Dismiss ${u.name}`}>Dismiss</button>
              </>
            ) : (
              <>
                <div className="h-1.5 min-w-24 flex-1 rounded-full bg-bg-elevated"><div className="h-full rounded-full bg-accent-primary" style={{ width: `${u.progress * 100}%` }} /></div>
                <span className="num w-9 text-end">{Math.round(u.progress * 100)}%</span>
              </>
            )}
          </div>
        ))}
        {extractable.map((z) => (
          <div key={z} className="flex flex-wrap items-center gap-3 border-b border-border-subtle bg-bg-elevated px-4 py-2 text-xs" data-testid="extract-offer">
            <FolderOpen className="h-3.5 w-3.5 text-text-primary" />
            <span className="min-w-0 flex-1 truncate">Uploaded <span className="font-mono">{z}</span>, unpack it here?</span>
            <button className="btn-primary btn-sm min-h-11 sm:min-h-0" disabled={extracting === z} onClick={() => void extractZip(z)}>
              {extracting === z ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Extract .zip
            </button>
            <button className="btn-ghost btn-sm min-h-11 sm:min-h-0" onClick={() => setExtractable((x) => x.filter((y) => y !== z))} aria-label={`Dismiss ${z}`}>Dismiss</button>
          </div>
        ))}
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th className="w-8"><input type="checkbox" checked={allChecked} onChange={() => setSelected(allChecked ? new Set() : new Set(entries.map((e) => e.path)))} aria-label="Select all" /></th>
                <th>Name</th>
                <th className="w-28">Size</th>
                <th className="hidden w-40 sm:table-cell">Modified</th>
                <th className="w-32 text-end">Actions</th>
              </tr>
            </thead>
            <tbody>
              {dir !== "/" && (
                <tr>
                  <td />
                  <td colSpan={4}>
                    <Droppable id={`dir:${parent(dir)}`} className="rounded-lg">
                      <button onClick={() => setDir(parent(dir))} className="flex items-center gap-2 text-text-secondary hover:text-text-primary"><Folder className="h-4 w-4" /> ..</button>
                    </Droppable>
                  </td>
                </tr>
              )}
              {entries.map((e) => {
                const row = (
                  <div className="flex items-center gap-2">
                    {e.isDir ? <Folder className="h-4 w-4 shrink-0 text-status-pending" /> : <File className="h-4 w-4 shrink-0 text-text-secondary" />}
                    <button onClick={() => open(e)} className={cn("truncate text-start", e.isDir || EDITABLE.test(e.name) ? "text-text-primary hover:text-text-primary" : "text-text-secondary")}>{e.name}</button>
                  </div>
                );
                return (
                  <tr key={e.path} className={cn(selected.has(e.path) && "bg-bg-elevated")}>
                    <td><input type="checkbox" checked={selected.has(e.path)} onChange={() => setSelected((s) => { const n = new Set(s); if (n.has(e.path)) n.delete(e.path); else n.add(e.path); return n; })} aria-label={`Select ${e.name}`} /></td>
                    <td>
                      {e.isDir ? (
                        <Droppable id={`dir:${e.path}`} className="rounded-lg">
                          <Draggable handle id={`item:${e.path}`}>{row}</Draggable>
                        </Droppable>
                      ) : (
                        <Draggable handle id={`item:${e.path}`}>{row}</Draggable>
                      )}
                    </td>
                    <td className="font-mono text-xs text-text-secondary">{e.isDir ? "-" : formatBytes(e.size)}</td>
                    <td className="hidden text-xs text-text-secondary sm:table-cell">{dateTime(e.modifiedAt)}</td>
                    <td className="text-end">
                      <div className="inline-flex gap-1">
                        {!e.isDir && EDITABLE.test(e.name) && <button className="rounded p-1.5 text-text-secondary hover:bg-bg-elevated hover:text-text-primary" onClick={() => open(e)} title="Edit"><Pencil className="h-3.5 w-3.5" /></button>}
                        {!e.isDir && <a className="rounded p-1.5 text-text-secondary hover:bg-bg-elevated hover:text-text-primary" href={`/api/servers/${serverId}/files/download?path=${encodeURIComponent(e.path)}`} title="Download"><Download className="h-3.5 w-3.5" /></a>}
                        <button className="rounded p-1.5 text-text-secondary hover:bg-bg-elevated hover:text-text-primary" title="Rename" onClick={async () => { const n = await prompt({ title: "Rename", label: "New name", defaultValue: e.name, confirmLabel: "Rename" }); if (n && n !== e.name) await act(() => renameFile(serverId, e.path, join(dir, n))); }}><span className="text-xs">Aa</span></button>
                        <button className="rounded p-1.5 text-text-secondary hover:bg-status-offline/20 hover:text-status-offline" title="Delete" onClick={async () => (await confirm({ title: `Delete ${e.name}?`, body: e.isDir ? "The folder and everything inside it is removed." : undefined, confirmLabel: "Delete" })) && act(() => deleteFiles(serverId, [e.path]))}><Trash2 className="h-3.5 w-3.5" /></button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!loading && entries.length === 0 && (
                <tr><td colSpan={5} className="py-10 text-center text-text-secondary">This folder is empty, drag files here to upload.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="border-t border-border-subtle px-4 py-2 text-xs text-text-secondary">Tip: drag a file or folder onto another folder (or a breadcrumb) to move it.</p>
      </div>
      <DragOverlay>{dragging && <div className="card flex items-center gap-2 px-3 py-2 text-sm">{dragging.isDir ? <Folder className="h-4 w-4 text-status-pending" /> : <File className="h-4 w-4" />}{dragging.name}</div>}</DragOverlay>
      <Modal open={!!editor} onClose={async () => {
        if (editor && editor.content !== editor.original && !(await confirm({ title: "Discard unsaved changes?", confirmLabel: "Discard" }))) return;
        setEditor(null);
      }} title={editor?.path ?? ""} wide>
        {editor && (
          <div className="space-y-3">
            <CodeEditor
              filename={editor.path}
              value={editor.content}
              onChange={(v) => setEditor({ ...editor, content: v })}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === "s") {
                  e.preventDefault();
                  void save();
                }
                if (e.key === "Tab") {
                  e.preventDefault();
                  const el = e.currentTarget;
                  const { selectionStart: s, selectionEnd: en } = el;
                  const v = editor.content.slice(0, s) + "  " + editor.content.slice(en);
                  setEditor({ ...editor, content: v });
                  requestAnimationFrame(() => el.setSelectionRange(s + 2, s + 2));
                }
              }}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-text-secondary">{editor.content !== editor.original ? "Unsaved changes · Ctrl+S to save" : "Saved"}</span>
              <div className="flex gap-2">
                <button className="btn-ghost" disabled={snapshotting || !!snapshotBlocked} onClick={() => void snapshot()} title={snapshotBlocked ?? "Back up the whole server first, so you can undo this edit"} data-testid="editor-snapshot">
                  {snapshotting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />} Snapshot
                </button>
                <button className="btn-primary" disabled={saving} onClick={save}><Save className="h-4 w-4" /> Save</button>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </DndContext>
  );
}
