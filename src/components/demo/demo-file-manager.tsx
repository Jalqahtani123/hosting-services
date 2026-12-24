"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent, type ReactNode } from "react";
import { ChevronRight, Download, File as FileIcon, FilePlus, Folder, FolderInput, FolderPlus, Home, Pencil, RefreshCw, RotateCcw, Save, Trash2, Upload, UploadCloud, Camera, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Modal } from "@/components/ui/primitives";
import { CodeEditor } from "@/components/server/code-editor";
import { formatBytes } from "@/lib/demo-sim";
import {
  MAX_EDIT_CHARS,
  MAX_FS_USER_NODES,
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_FILES,
  MAX_VIEW_BYTES,
  baseName,
  breadcrumbs,
  createFile,
  createFolder,
  deleteNodes,
  getNode,
  initialFs,
  isEditableName,
  opensInEditor,
  listDir,
  moveNodes,
  parentOf,
  renameNode,
  reservedJarNames,
  saveFile,
  uploadFile,
  withPluginJars,
  type DemoFs,
  type FsError,
  type FsNode,
  type MoveResult,
} from "@/lib/demo-fs";
import type { DemoFile } from "@/lib/demo-files";
import { matchesFilter } from "@/lib/demo-search";
import { useDemo } from "./demo-context";
import { MoveDialog } from "./demo-move-dialog";

type Dialog =
  | { kind: "newFolder" }
  | { kind: "newFile" }
  | { kind: "rename"; path: string }
  | { kind: "delete"; paths: string[] }
  | { kind: "move"; paths: string[] }
  | { kind: "reset" }
  | { kind: "discard" };
/** Sent by the command palette: show this path (open its folder, open a text file in the editor, or highlight its row). `seq` makes a repeated request for the same path count. */
export type FileNavRequest = { path: string; seq: number };
type Editor = { path: string; content: string; original: string; /** an uploaded text file too large to show */ noPreview: boolean };

/** Neutral highlight of a drop target, like the upload dropzone (not the accent colour). */
const dropCls = "bg-accent-muted outline outline-2 -outline-offset-2 outline-accent-primary";
const iconBtn = "flex h-11 w-11 items-center justify-center rounded-lg text-text-secondary hover:bg-bg-elevated hover:text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-primary lg:h-9 lg:w-9";
/** Custom drag type of a row being moved inside the manager: an OS file drop never carries it, and a row drag never carries "Files". */
const ROW_DRAG = "application/x-demo-fm-paths";
const isRowDrag = (dt: DataTransfer | null) => !!dt && Array.from(dt.types ?? []).includes(ROW_DRAG);
const hasFiles = (dt: DataTransfer | null) => !!dt && (Array.from(dt.types ?? []).includes("Files") || dt.files.length > 0);

/** Name prompt: one labelled text field. `onSubmit` returns an error message to keep the dialog open, or null to close it. */
function NameDialog({ title, label, okLabel, initial = "", placeholder, onSubmit, onClose }: { title: string; label: string; okLabel: string; initial?: string; placeholder?: string; onSubmit: (value: string) => string | null; onClose: () => void }) {
  const { tr, lang } = useDemo();
  const [value, setValue] = useState(initial);
  const [err, setErr] = useState<string | null>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const r = onSubmit(value);
    if (r) setErr(r);
  };
  return (
    <Modal open onClose={onClose} title={title} dir={lang === "ar" ? "rtl" : "ltr"} lang={lang} closeLabel={tr("demo.fm.close")}>
      <form onSubmit={submit} className="space-y-3">
        <label className="block text-sm text-text-secondary">
          <span className="eyebrow">{label}</span>
          <input className="input num mt-1 w-full" dir="ltr" value={value} onChange={(e) => { setValue(e.target.value); setErr(null); }} maxLength={64} placeholder={placeholder} autoFocus autoComplete="off" spellCheck={false} data-testid="demo-fm-name-input" />
        </label>
        <p className="min-h-5 text-sm text-status-offline" role="alert" data-testid="demo-fm-dialog-error">{err ?? ""}</p>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost min-h-11 lg:min-h-9" onClick={onClose}>{tr("demo.fm.cancel")}</button>
          <button type="submit" className="btn-primary min-h-11 lg:min-h-9" data-testid="demo-fm-dialog-ok">{okLabel}</button>
        </div>
      </form>
    </Modal>
  );
}

function ConfirmDialog({ title, body, okLabel, danger = true, onOk, onClose }: { title: string; body: ReactNode; okLabel: string; danger?: boolean; onOk: () => void; onClose: () => void }) {
  const { tr, lang } = useDemo();
  return (
    <Modal open onClose={onClose} title={title} dir={lang === "ar" ? "rtl" : "ltr"} lang={lang} closeLabel={tr("demo.fm.close")}>
      <p className="text-sm text-text-secondary">{body}</p>
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className="btn-ghost min-h-11 lg:min-h-9" onClick={onClose} autoFocus>{tr("demo.fm.cancel")}</button>
        <button type="button" className={cn(danger ? "btn-danger" : "btn-primary", "min-h-11 lg:min-h-9")} onClick={onOk} data-testid="demo-fm-confirm-ok">{okLabel}</button>
      </div>
    </Modal>
  );
}

/**
 * Twin of the real file manager, running on an in-memory tree (src/lib/demo-fs.ts). Nothing is sent anywhere: no request,
 * no storage. Uploads are temporary files; a small text upload is read once with File.text() so it can be viewed, and is
 * only ever shown as plain text inside the editor's textarea.
 */
function DemoFileManagerImpl({ jars, fs, setFs, request }: { jars: DemoFile[]; /** owned by the panel so the Plugins tab can see which names /plugins already uses */ fs: DemoFs; setFs: (next: DemoFs) => void; request: FileNavRequest | null }) {
  const { tr, lang, sandbox } = useDemo();
  const fsRef = useRef(fs);
  fsRef.current = fs;
  const [dir, setDir] = useState("/");
  const [filter, setFilter] = useState("");
  const [flash, setFlash] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [over, setOver] = useState(false);
  /** Folder row, ".." row or breadcrumb currently under a dragged row. */
  const [dropAt, setDropAt] = useState<string | null>(null);
  const dragging = useRef<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [editError, setEditError] = useState("");
  const input = useRef<HTMLInputElement>(null);

  const view = useMemo(() => withPluginJars(fs, jars), [fs, jars]);
  const reserved = useMemo(() => reservedJarNames(jars), [jars]);
  const all = listDir(view, dir);
  const entries = filter.trim() ? all.filter((e) => matchesFilter(baseName(e.path), filter)) : all;
  const crumbs = breadcrumbs(dir);
  // Managed plugin jars belong to the Plugins tab: they can neither be selected nor deleted here. `sel` drops paths that no longer exist or became managed (e.g. after a Plugins-tab toggle).
  const selectable = entries.filter((e) => !e.managed && !e.locked);
  const sel = new Set(selectable.filter((e) => selected.has(e.path)).map((e) => e.path));
  const allChecked = selectable.length > 0 && sel.size === selectable.length;
  const tableBox = useRef<HTMLDivElement>(null);

  const commit = (next: DemoFs) => {
    fsRef.current = next;
    setFs(next);
  };
  const errText = (e: FsError, ctx: "upload" | "edit" | "name" = "name") => {
    if (ctx === "upload" && e === "tooLarge") return tr("demo.files.err.tooLarge", { max: formatBytes(MAX_UPLOAD_BYTES) });
    if (e === "tooLarge") return tr("demo.fm.err.editTooLarge");
    if (e === "empty") return tr("demo.files.err.empty");
    if (e === "tooManyTemp") return tr("demo.files.err.tooManyTemp", { max: MAX_UPLOAD_FILES });
    if (e === "tooMany") return tr("demo.files.err.tooMany", { max: MAX_FS_USER_NODES });
    return tr(`demo.fm.err.${e}`);
  };
  const go = (d: string) => {
    setDir(d);
    setFilter("");
    setFlash(null);
    setSelected(new Set());
    setError(null);
  };

  /* ── upload ── */
  const readText = async (f: File): Promise<string | undefined> => {
    if (f.size <= 0 || f.size > MAX_VIEW_BYTES || !isEditableName(f.name)) return undefined;
    try {
      return await f.text();
    } catch {
      return undefined;
    }
  };
  const addFiles = async (list: File[]) => {
    if (list.length === 0) return;
    const target = dir;
    const picked = await Promise.all(list.slice(0, MAX_UPLOAD_FILES + 2).map(async (f) => ({ name: f.name, size: f.size, text: await readText(f) })));
    let next = fsRef.current;
    let err: string | null = null;
    let last = "";
    for (const f of picked) {
      const r = uploadFile(next, target, f, reserved);
      if (!r.ok) {
        err = errText(r.error, "upload");
        break;
      }
      next = r.fs;
      last = baseName(r.path);
    }
    commit(next);
    setError(err);
    setNotice(last ? tr("demo.files.added", { name: last }) : "");
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    void addFiles(Array.from(e.dataTransfer.files));
  };
  const onPick = (e: ChangeEvent<HTMLInputElement>) => {
    void addFiles(Array.from(e.target.files ?? []));
    e.target.value = "";
  };

  /* ── editor ── */
  const open = (n: FsNode) => {
    if (n.kind === "dir") return go(n.path);
    if (!opensInEditor(n)) return;
    setEditError("");
    setEditor({ path: n.path, content: n.content ?? "", original: n.content ?? "", noPreview: n.content === undefined });
  };
  const showRef = useRef<(path: string) => void>(() => {});
  showRef.current = (path: string) => {
    const n = getNode(view, path);
    if (!n) return;
    if (n.kind === "dir") return go(n.path);
    go(parentOf(n.path));
    if (opensInEditor(n)) open(n);
    else setFlash(n.path);
  };
  useEffect(() => {
    if (request) showRef.current(request.path);
  }, [request]);
  useEffect(() => {
    if (flash) tableBox.current?.querySelector('[data-flash="true"]')?.scrollIntoView({ block: "nearest" });
  }, [flash, dir]);
  const save = () => {
    if (!editor || editor.noPreview) return;
    const r = saveFile(fsRef.current, editor.path, editor.content);
    if (!r.ok) return setEditError(errText(r.error, "edit"));
    commit(r.fs);
    setEditError("");
    setEditor({ ...editor, original: editor.content });
    setNotice(tr("demo.fm.notice.saved", { name: baseName(editor.path) }));
  };
  const dirty = !!editor && editor.content !== editor.original;
  const dirtyRef = useRef(dirty);
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);
  const closeEditor = useCallback(() => (dirtyRef.current ? setDialog({ kind: "discard" }) : setEditor(null)), []);
  const closeDialog = useCallback(() => setDialog(null), []);

  /* ── dialogs ── */
  const doDelete = (paths: string[]) => {
    const before = fsRef.current;
    const removed = paths.filter((p) => { const n = getNode(before, p); return !!n && !n.managed && !n.locked; }).length;
    commit(deleteNodes(before, paths));
    setSelected(new Set());
    setDialog(null);
    setNotice(tr("demo.fm.notice.deleted", { n: removed }));
    // the dialog's focus return would land on a button that no longer exists: park focus on the table instead of the page
    requestAnimationFrame(() => tableBox.current?.focus());
  };
  const doReset = () => {
    commit(initialFs());
    setDir("/");
    setFilter("");
    setFlash(null);
    setSelected(new Set());
    setEditor(null);
    setError(null);
    setDialog(null);
    setNotice(tr("demo.fm.notice.reset"));
  };
  const doMove = (paths: readonly string[], dest: string) => {
    const r = moveNodes(fsRef.current, paths, dest, { reserved });
    commit(r.fs);
    setSelected(new Set());
    setDialog(null);
    // full success is announced politely; a partial or empty result is an alert (never both)
    setNotice(r.skipped.length ? "" : moveMessage(r));
    setError(r.skipped.length ? moveMessage(r) : null);
    // the dialog's focus return (or a dragged row) would land on something that moved away: park focus on the table
    requestAnimationFrame(() => tableBox.current?.focus());
  };
  const moveMessage = (r: MoveResult) => {
    const first = r.skipped[0];
    if (!first) return tr("demo.fm.move.moved", { n: r.moved.length });
    const detail = `${baseName(first.path)}: ${tr(`demo.fm.move.reason.${first.reason}`)}`;
    return r.moved.length ? tr("demo.fm.move.partial", { moved: r.moved.length, skipped: r.skipped.length, detail }) : tr("demo.fm.move.none", { detail });
  };
  /** Drag handlers of anything rows can be dropped on. Only row drags are handled here; OS file drags fall through to the upload zone. */
  const dropProps = (target: string) => ({
    onDragOver: (e: DragEvent) => {
      if (!isRowDrag(e.dataTransfer)) return;
      e.preventDefault();
      e.stopPropagation();
      const bad = !!dragging.current?.some((p) => target === p || target.startsWith(p + "/"));
      e.dataTransfer.dropEffect = dialog || editor || bad ? "none" : "move";
      setDropAt(dialog || editor || bad ? null : target);
    },
    onDragLeave: (e: DragEvent) => {
      if (isRowDrag(e.dataTransfer) && !e.currentTarget.contains(e.relatedTarget as Node | null)) setDropAt((cur) => (cur === target ? null : cur));
    },
    onDrop: (e: DragEvent) => {
      if (!isRowDrag(e.dataTransfer)) return;
      e.preventDefault();
      e.stopPropagation();
      setDropAt(null);
      let paths = dragging.current;
      dragging.current = null;
      if (!paths) {
        try {
          const raw: unknown = JSON.parse(e.dataTransfer.getData(ROW_DRAG));
          paths = Array.isArray(raw) ? raw.filter((p): p is string => typeof p === "string").slice(0, 200) : null;
        } catch {
          paths = null;
        }
      }
      if (dialog || editor || !paths?.length) return;
      doMove(paths, target);
    },
  });
  const blockedManaged = (e: FsNode) => setError(e.locked ? tr("demo.fm.err.protected") : tr("demo.fm.managed"));
  const guarded = (e: FsNode) => !!e.managed || !!e.locked;
  const guardTitle = (e: FsNode) => (e.locked ? tr("demo.fm.err.protected") : tr("demo.fm.managed"));
  const renaming = dialog?.kind === "rename" ? getNode(view, dialog.path) : undefined;

  return (
    <div
      className={cn("card relative min-w-0 overflow-hidden", over && "border-border-strong ring-2 ring-accent-primary/40")}
      data-testid="demo-files-drop"
      onDragOver={(e) => {
        if (isRowDrag(e.dataTransfer)) {
          e.preventDefault(); // a row dragged over empty space: never an upload, never navigates, no move cursor
          e.dataTransfer.dropEffect = "none";
          return;
        }
        if (!hasFiles(e.dataTransfer)) return;
        e.preventDefault();
        if (dialog || editor) return; // events bubbling out of a portaled dialog must not light up or feed the drop zone
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(e) => {
        if (isRowDrag(e.dataTransfer)) {
          e.preventDefault();
          setDropAt(null);
          return;
        }
        if (!hasFiles(e.dataTransfer)) return;
        if (dialog || editor) {
          e.preventDefault(); // still stop the browser from opening the file
          setOver(false);
          return;
        }
        onDrop(e);
      }}
    >
      {over && (
        <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center bg-bg-canvas/95 text-text-primary" data-testid="demo-files-overlay">
          <div className="m-3 flex h-[calc(100%-1.5rem)] w-[calc(100%-1.5rem)] flex-col items-center justify-center rounded-xl border-2 border-dashed border-border-subtle bg-bg-elevated">
            <UploadCloud className="h-12 w-12" aria-hidden />
            <div className="mt-2 px-3 text-center font-semibold"><bdi dir="ltr">{tr("demo.fm.dropOverlay", { dir })}</bdi></div>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 border-b border-border-subtle p-3">
        <nav className="flex min-w-0 flex-1 flex-wrap items-center gap-1 text-sm" aria-label={tr("demo.fm.crumbs")} dir="ltr">
          <button type="button" onClick={() => go("/")} className={cn("flex min-h-11 items-center gap-1 rounded-lg px-2 text-text-secondary hover:bg-bg-elevated lg:min-h-9", dropAt === "/" && dropCls)} data-testid="demo-crumb-root" {...dropProps("/")}><Home className="h-4 w-4" aria-hidden /> {tr("demo.fm.root")}</button>
          {crumbs.map((c, i) => (
            <span key={c.path} className="flex items-center gap-1">
              <ChevronRight className="h-3.5 w-3.5 text-text-secondary rtl:rotate-180" aria-hidden />
              <button type="button" onClick={() => go(c.path)} aria-current={i === crumbs.length - 1 ? "page" : undefined} className={cn("min-h-11 rounded-lg px-2 text-text-secondary hover:bg-bg-elevated lg:min-h-9", dropAt === c.path && dropCls)} data-testid={`demo-crumb-${c.name}`} {...dropProps(c.path)}>{c.name}</button>
            </span>
          ))}
        </nav>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className="btn-ghost btn-sm min-h-11 lg:min-h-9" aria-disabled="true" title={tr("demo.sandbox.toast")} aria-label={tr("demo.fm.refresh")} onClick={sandbox}><RefreshCw className="h-3.5 w-3.5" aria-hidden /></button>
          <button type="button" className="btn-ghost btn-sm min-h-11 lg:min-h-9" onClick={() => setDialog({ kind: "newFolder" })} data-testid="demo-fm-new-folder"><FolderPlus className="h-3.5 w-3.5" aria-hidden /> {tr("demo.fm.folder")}</button>
          <button type="button" className="btn-ghost btn-sm min-h-11 lg:min-h-9" onClick={() => setDialog({ kind: "newFile" })} data-testid="demo-fm-new-file"><FilePlus className="h-3.5 w-3.5" aria-hidden /> {tr("demo.fm.file")}</button>
          <button type="button" className="btn-primary btn-sm min-h-11 lg:min-h-9" onClick={() => input.current?.click()} data-testid="demo-files-add"><Upload className="h-3.5 w-3.5" aria-hidden /> {tr("demo.fm.upload")}</button>
          <button type="button" className="btn-ghost btn-sm min-h-11 lg:min-h-9" onClick={() => setDialog({ kind: "reset" })} data-testid="demo-fm-reset"><RotateCcw className="h-3.5 w-3.5" aria-hidden /> {tr("demo.fm.reset")}</button>
          {sel.size > 0 && (
            <button type="button" className="btn-ghost btn-sm min-h-11 lg:min-h-9" onClick={() => setDialog({ kind: "move", paths: [...sel] })} data-testid="demo-fm-move-selected"><FolderInput className="h-3.5 w-3.5" aria-hidden /> {tr("demo.fm.moveN", { n: sel.size })}</button>
          )}
          {sel.size > 0 && (
            <button type="button" className="btn-danger btn-sm min-h-11 lg:min-h-9" onClick={() => setDialog({ kind: "delete", paths: [...sel] })} data-testid="demo-fm-delete-selected"><Trash2 className="h-3.5 w-3.5" aria-hidden /> {tr("demo.fm.deleteN", { n: sel.size })}</button>
          )}
          <input ref={input} type="file" multiple className="sr-only" tabIndex={-1} aria-label={tr("demo.fm.pick")} onChange={onPick} />
        </div>
      </div>

      <div className="relative border-b border-border-subtle px-3 py-2">
        <Search className="pointer-events-none absolute start-6 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary" aria-hidden />
        <input
          type="text"
          className="input min-h-11 w-full ps-9 pe-11 text-start lg:min-h-9"
          value={filter}
          onChange={(e) => {
            const v = e.target.value;
            setFilter(v);
            // rows the new filter hides stop being selected, so they never come back checked
            setSelected((s) => new Set([...s].filter((p) => matchesFilter(baseName(p), v))));
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape" && filter) {
              e.preventDefault();
              setFilter("");
            }
          }}
          placeholder={tr("demo.fm.filter")}
          aria-label={tr("demo.fm.filter")}
          maxLength={64}
          autoComplete="off"
          spellCheck={false}
          data-testid="demo-fm-filter"
        />
        {filter && (
          <button type="button" onClick={(e) => { setFilter(""); e.currentTarget.parentElement?.querySelector("input")?.focus(); }} className="absolute end-3 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-text-secondary hover:bg-bg-elevated hover:text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-primary lg:h-9 lg:w-9" aria-label={tr("demo.fm.filter.clear")} data-testid="demo-fm-filter-clear"><X className="h-4 w-4" aria-hidden /></button>
        )}
      </div>

      <div className="space-y-0.5 border-b border-border-subtle px-4 py-2 text-xs text-text-secondary">
        <p>{tr("demo.fm.drop", { max: MAX_UPLOAD_FILES, size: formatBytes(MAX_UPLOAD_BYTES) })}</p>
        <p data-testid="demo-files-privacy">{tr("demo.fm.privacy")}</p>
      </div>
      <p className={cn("px-4 text-sm font-medium text-status-offline", error ? "py-2" : "h-0 overflow-hidden")} role="alert" data-testid="demo-files-error">{error ?? ""}</p>
      <p className="sr-only" role="status" aria-live="polite" data-testid="demo-fm-notice">{notice}</p>

      <div className="table-scroll outline-none" ref={tableBox} tabIndex={-1}>
        <table className="data-table" data-testid="demo-fm-table">
          <caption className="sr-only">{tr("demo.fm.table")}</caption>
          <thead>
            <tr>
              <th scope="col" className="w-10"><input type="checkbox" className="h-5 w-5" checked={allChecked} disabled={selectable.length === 0} onChange={() => setSelected(allChecked ? new Set() : new Set(selectable.map((e) => e.path)))} aria-label={tr("demo.fm.selectAll")} /></th>
              <th scope="col" className="text-start">{tr("demo.fm.col.name")}</th>
              <th scope="col" className="w-28 text-start">{tr("demo.fm.col.size")}</th>
              <th scope="col" className="hidden w-40 text-start sm:table-cell">{tr("demo.fm.col.modified")}</th>
              <th scope="col" className="w-56 text-end lg:w-48">{tr("demo.fm.col.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {dir !== "/" && (
              <tr className={cn(dropAt === parentOf(dir) && dropCls)} data-testid="demo-fm-up-row" {...dropProps(parentOf(dir))}>
                <td />
                <td colSpan={4}>
                  <button type="button" onClick={() => go(parentOf(dir))} className="flex min-h-11 items-center gap-2 text-text-secondary hover:text-text-primary lg:min-h-9" aria-label={tr("demo.fm.up")} data-testid="demo-fm-up"><Folder className="h-4 w-4" aria-hidden /> <span dir="ltr">..</span></button>
                </td>
              </tr>
            )}
            {entries.length === 0 && (
              <tr>
                <td />
                <td colSpan={4} className="py-6 text-sm text-text-secondary">{all.length ? <span role="status" data-testid="demo-fm-filter-empty">{tr("demo.fm.filter.none")}</span> : <span data-testid="demo-fm-empty">{tr("demo.fm.empty")}</span>}</td>
              </tr>
            )}
            {entries.map((e) => {
              const name = baseName(e.path);
              const editable = opensInEditor(e);
              const label = e.kind === "dir" ? <Folder className="h-4 w-4 shrink-0 text-accent-primary" aria-hidden /> : <FileIcon className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden />;
              return (
                <tr key={e.path} className={cn(sel.has(e.path) && "bg-bg-elevated", flash === e.path && "bg-bg-elevated outline outline-2 -outline-offset-2 outline-accent-primary", dropAt === e.path && dropCls)} data-flash={flash === e.path ? "true" : undefined} data-testid={`demo-fm-row-${name}`} {...(e.kind === "dir" ? dropProps(e.path) : {})}>
                  <td><input type="checkbox" className="h-5 w-5" checked={sel.has(e.path)} onChange={() => setSelected((s) => { const n = new Set(s); if (n.has(e.path)) n.delete(e.path); else n.add(e.path); return n; })} aria-label={tr("demo.fm.select", { name })} disabled={guarded(e)} /></td>
                  <td>
                    <div
                      className="flex items-center gap-2"
                      draggable={!guarded(e)}
                      title={guarded(e) ? undefined : tr("demo.fm.move.drag")}
                      onDragStart={(ev) => {
                        if (guarded(e) || dialog || editor) return ev.preventDefault();
                        const paths = sel.has(e.path) ? [...sel] : [e.path];
                        dragging.current = paths;
                        ev.dataTransfer.effectAllowed = "move";
                        ev.dataTransfer.setData(ROW_DRAG, JSON.stringify(paths));
                      }}
                      onDragEnd={() => {
                        dragging.current = null;
                        setDropAt(null);
                      }}
                    >
                      {label}
                      {e.kind === "dir" || editable ? (
                        <button type="button" onClick={() => open(e)} className="min-h-11 truncate text-start text-text-primary hover:text-text-primary lg:min-h-9" dir="ltr" aria-label={e.kind === "dir" ? tr("demo.fm.open", { name }) : undefined}>{name}</button>
                      ) : (
                        <span className="truncate text-text-secondary" dir="ltr">{name}</span>
                      )}
                      {e.temp && <span className="shrink-0 rounded border border-border-subtle bg-bg-elevated px-1.5 text-[10px] text-text-primary">{tr("demo.fm.temp")}</span>}
                    </div>
                  </td>
                  <td className="num text-xs text-text-secondary" dir="ltr">{e.kind === "dir" ? "-" : formatBytes(e.size)}</td>
                  <td className="num hidden text-xs text-text-secondary sm:table-cell" dir="ltr">{e.modified}</td>
                  <td>
                    <div className="flex justify-end gap-0.5">
                      {editable && <button type="button" className={iconBtn} onClick={() => open(e)} title={tr("demo.fm.edit", { name })} aria-label={tr("demo.fm.edit", { name })} data-testid={`demo-fm-edit-${name}`}><Pencil className="h-3.5 w-3.5" aria-hidden /></button>}
                      {e.kind === "file" && <button type="button" className={cn(iconBtn, "cursor-not-allowed opacity-60")} aria-disabled="true" onClick={sandbox} title={tr("demo.fm.noDownload")} aria-label={tr("demo.fm.download", { name })}><Download className="h-3.5 w-3.5" aria-hidden /></button>}
                      <button type="button" className={cn(iconBtn, guarded(e) && "cursor-not-allowed opacity-60")} aria-disabled={guarded(e) || undefined} onClick={() => (guarded(e) ? blockedManaged(e) : setDialog({ kind: "move", paths: [e.path] }))} title={guarded(e) ? guardTitle(e) : tr("demo.fm.move.row", { name })} aria-label={tr("demo.fm.move.row", { name })} data-testid={`demo-fm-move-${name}`}><FolderInput className="h-3.5 w-3.5" aria-hidden /></button>
                      <button type="button" className={cn(iconBtn, guarded(e) && "cursor-not-allowed opacity-60")} aria-disabled={guarded(e) || undefined} onClick={() => (guarded(e) ? blockedManaged(e) : setDialog({ kind: "rename", path: e.path }))} title={guarded(e) ? guardTitle(e) : tr("demo.fm.rename", { name })} aria-label={tr("demo.fm.rename", { name })} data-testid={`demo-fm-rename-${name}`}><span className="text-xs" aria-hidden>Aa</span></button>
                      <button type="button" className={cn(iconBtn, "hover:text-status-offline", guarded(e) && "cursor-not-allowed opacity-60")} aria-disabled={guarded(e) || undefined} onClick={() => (guarded(e) ? blockedManaged(e) : setDialog({ kind: "delete", paths: [e.path] }))} title={guarded(e) ? guardTitle(e) : tr("demo.fm.delete", { name })} aria-label={tr("demo.fm.delete", { name })} data-testid={`demo-fm-delete-${name}`}><Trash2 className="h-3.5 w-3.5" aria-hidden /></button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {dialog?.kind === "newFolder" && (
        <NameDialog
          title={tr("demo.fm.newFolder.title")}
          label={tr("demo.fm.newFolder.label")}
          okLabel={tr("demo.fm.newFolder.ok")}
          onClose={closeDialog}
          onSubmit={(v) => {
            const r = createFolder(fsRef.current, dir, v, reserved);
            if (!r.ok) return errText(r.error);
            commit(r.fs);
            setDialog(null);
            setNotice(tr("demo.fm.notice.created", { name: baseName(r.path) }));
            return null;
          }}
        />
      )}
      {dialog?.kind === "newFile" && (
        <NameDialog
          title={tr("demo.fm.newFile.title")}
          label={tr("demo.fm.newFile.label")}
          okLabel={tr("demo.fm.newFile.ok")}
          placeholder="config.yml"
          onClose={closeDialog}
          onSubmit={(v) => {
            const r = createFile(fsRef.current, dir, v, reserved);
            if (!r.ok) return errText(r.error);
            commit(r.fs);
            setDialog(null);
            setNotice(tr("demo.fm.notice.created", { name: baseName(r.path) }));
            setEditError("");
            setEditor({ path: r.path, content: "", original: "", noPreview: false });
            return null;
          }}
        />
      )}
      {dialog?.kind === "rename" && renaming && (
        <NameDialog
          title={tr("demo.fm.rename.title")}
          label={tr("demo.fm.rename.label")}
          okLabel={tr("demo.fm.rename.ok")}
          initial={baseName(renaming.path)}
          onClose={closeDialog}
          onSubmit={(v) => {
            const r = renameNode(fsRef.current, renaming.path, v, reserved);
            if (!r.ok) return errText(r.error);
            commit(r.fs);
            setDialog(null);
            setSelected(new Set());
            setNotice(tr("demo.fm.notice.renamed", { name: baseName(r.path) }));
            return null;
          }}
        />
      )}
      {dialog?.kind === "move" && <MoveDialog fs={fs} paths={dialog.paths} reserved={reserved} onMove={(dest) => doMove(dialog.paths, dest)} onClose={closeDialog} />}
      {dialog?.kind === "delete" && <ConfirmDialog title={tr("demo.fm.delete.title", { n: dialog.paths.length })} body={tr("demo.fm.delete.body")} okLabel={tr("demo.fm.delete.ok")} onClose={closeDialog} onOk={() => doDelete(dialog.paths)} />}
      {dialog?.kind === "reset" && <ConfirmDialog title={tr("demo.fm.reset.title")} body={tr("demo.fm.reset.body")} okLabel={tr("demo.fm.reset.ok")} onClose={closeDialog} onOk={doReset} />}

      <Modal open={!!editor} onClose={closeEditor} title={editor ? tr("demo.fm.editor.title", { name: baseName(editor.path) }) : ""} wide dir={lang === "ar" ? "rtl" : "ltr"} lang={lang} closeLabel={tr("demo.fm.close")}>
        {editor && (
          <div className="space-y-3" data-testid="demo-fm-editor">
            {editor.noPreview ? (
              <p className="rounded-xl border border-border-subtle bg-bg-inset p-4 text-sm text-text-secondary" data-testid="demo-fm-nopreview">{tr("demo.fm.editor.noPreview")}</p>
            ) : (
              <CodeEditor
                value={editor.content}
                filename={baseName(editor.path)}
                onChange={(v) => {
                  setEditError(v.length > MAX_EDIT_CHARS ? tr("demo.fm.err.editTooLarge") : "");
                  setEditor((cur) => (cur ? { ...cur, content: v.slice(0, MAX_EDIT_CHARS) } : cur));
                }}
                onKeyDown={(ev) => {
                  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "s") {
                    ev.preventDefault();
                    save();
                  }
                }}
              />
            )}
            <p className="min-h-5 text-sm text-status-offline" role="alert" data-testid="demo-fm-edit-error">{editError}</p>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-text-secondary" data-testid="demo-fm-editor-state">{editor.noPreview ? "" : dirty ? tr("demo.fm.editor.unsaved") : tr("demo.fm.editor.saved")}</span>
              <div className="flex gap-2">
                <button type="button" className="btn-ghost min-h-11 lg:min-h-9" aria-disabled="true" title={tr("demo.fm.noSnapshot")} onClick={sandbox}><Camera className="h-4 w-4" aria-hidden /> {tr("demo.fm.snapshot")}</button>
                <button type="button" className="btn-primary min-h-11 lg:min-h-9" onClick={save} disabled={editor.noPreview} data-testid="demo-fm-save"><Save className="h-4 w-4" aria-hidden /> {tr("demo.fm.editor.save")}</button>
              </div>
            </div>
          </div>
        )}
      </Modal>
      {dialog?.kind === "discard" && (
        <ConfirmDialog
          title={tr("demo.fm.discard.title")}
          body={tr("demo.fm.discard.body")}
          okLabel={tr("demo.fm.discard.ok")}
          onClose={closeDialog}
          onOk={() => {
            setDialog(null);
            setEditor(null);
          }}
        />
      )}
    </div>
  );
}

/** Memoised: the panel re-renders every 1.5 s for the telemetry, and a fresh render here would re-run the modals' focus handling. Its props are `jars` (changes with the Plugins tab), `fs` (changes only on file-manager edits) and the stable `setFs` state setter. */
export const DemoFileManager = memo(DemoFileManagerImpl);
