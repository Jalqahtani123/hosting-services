"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Maximize2, Minimize2, RotateCw, RefreshCcw, ZoomIn, ZoomOut } from "lucide-react";
import { isValidServerIconPng } from "@/lib/dnd-helpers";
import {
  EDIT_SOURCE_MAX_SIDE, ICON_MAX_FILE_BYTES, ICON_SIZE, PAN_STEP, PAN_STEP_FAST, SNIFF_BYTES, ZOOM_MAX, ZOOM_MIN, cropTransform, downscaleSteps, iconBackground, initialView, panBy, rotateView, setZoom, sniffImageSize, sourceProblem,
  switchMode, zoomBy, type CropMode, type CropView, type IconErrorCode,
} from "@/lib/icon-crop";
import { cn } from "@/lib/utils";
import { useT } from "@/components/i18n-provider";

const EDIT = 256;
const K = EDIT / ICON_SIZE;

class IconError extends Error {
  constructor(readonly code: IconErrorCode) {
    super(code);
  }
}

type Source = { src: CanvasImageSource; w: number; h: number };

function canvasOf(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

/** Halves a canvas-drawable `steps` times with smoothing (the source is released by the caller). */
function shrink(src: CanvasImageSource, w: number, h: number, steps: number): Source {
  let cur: CanvasImageSource = src;
  let cw = w;
  let ch = h;
  for (let i = 0; i < steps; i++) {
    const next = canvasOf(cw / 2, ch / 2);
    const ctx = next.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(cur, 0, 0, next.width, next.height);
    cur = next;
    cw = next.width;
    ch = next.height;
  }
  return { src: cur, w: cw, h: ch };
}

/** An SVG drawn through <img> (createImageBitmap rejects SVG blobs in some browsers) and rasterised at up to 512 px. */
async function svgToCanvas(file: File): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const nw = img.naturalWidth || 512;
    const nh = img.naturalHeight || 512;
    const k = 512 / Math.max(nw, nh);
    const c = canvasOf(nw * k, nh * k);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Decodes any browser-supported image (first frame of GIF / WebP / APNG, EXIF orientation applied). Throws IconError. */
async function decodeIcon(file: File): Promise<Source> {
  if (file.size === 0) throw new IconError("empty");
  if (file.size > ICON_MAX_FILE_BYTES) throw new IconError("tooBig");
  // Dimensions come from the header first, so an image over the pixel cap is refused before the browser allocates its pixels.
  const head = sniffImageSize(new Uint8Array(await file.slice(0, SNIFF_BYTES).arrayBuffer()));
  const early = head ? sourceProblem(head.w, head.h) : null;
  if (early) throw new IconError(early);
  let src: ImageBitmap | HTMLCanvasElement;
  try {
    src = file.type === "image/svg+xml" ? await svgToCanvas(file) : await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    try {
      src = await svgToCanvas(file);
    } catch {
      throw new IconError("decode");
    }
  }
  const problem = sourceProblem(src.width, src.height);
  if (problem) {
    if ("close" in src) src.close();
    throw new IconError(problem);
  }
  const steps = downscaleSteps(Math.max(src.width, src.height), EDIT_SOURCE_MAX_SIDE);
  const out = shrink(src, src.width, src.height, steps);
  if (steps > 0 && "close" in src) src.close();
  return steps > 0 ? out : { src, w: src.width, h: src.height };
}

/** Releases an ImageBitmap (canvases need nothing). */
function closeSource(s: Source) {
  if ("close" in s.src) s.src.close();
}

function paint(canvas: HTMLCanvasElement, s: Source, view: CropView, bg: string | null) {
  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (bg) {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  const t = cropTransform(view, s.w, s.h, canvas.width);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.setTransform(t.a, t.b, t.c, t.d, t.e, t.f);
  ctx.drawImage(s.src, 0, 0);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

/** Crops the picture into the 64x64 PNG Minecraft needs: pan, zoom, rotate, fit or fill, with a live true-size preview. */
export function IconCropper({ file, onDone, onCancel }: { file: File; onDone: (blob: Blob) => void; onCancel: () => void }) {
  const { t } = useT();
  const [source, setSource] = useState<Source | null>(null);
  const [error, setError] = useState<IconErrorCode | null>(null);
  const [view, setView] = useState<CropView>(() => initialView("fill", 1, 1));
  const [bgMode, setBgMode] = useState<"transparent" | "color">("transparent");
  const [bgColor, setBgColor] = useState("#000000");
  const [busy, setBusy] = useState(false);
  const editor = useRef<HTMLCanvasElement>(null);
  const real = useRef<HTMLCanvasElement>(null);
  const big = useRef<HTMLCanvasElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef(0);
  const bg = bgMode === "color" ? iconBackground(bgColor) : null;

  useEffect(() => {
    let alive = true;
    let loaded: Source | null = null;
    setSource(null);
    setError(null);
    decodeIcon(file).then(
      (s) => {
        if (!alive) return void closeSource(s);
        loaded = s;
        setSource(s);
        setView(initialView("fill", s.w, s.h));
      },
      (e) => alive && setError(e instanceof IconError ? e.code : "decode"),
    );
    return () => {
      alive = false;
      if (loaded) closeSource(loaded); // frees the decoded bitmap when the file changes or the cropper closes
    };
  }, [file]);

  /** Draws the editor, then the 64 px result into both previews (the true-size one and the enlarged one share the same pixels). */
  useEffect(() => {
    if (!source || !editor.current || !real.current || !big.current) return;
    paint(editor.current, source, view, bg);
    for (const c of [real.current, big.current]) {
      const ctx = c.getContext("2d")!;
      ctx.clearRect(0, 0, ICON_SIZE, ICON_SIZE);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(editor.current, 0, 0, ICON_SIZE, ICON_SIZE);
    }
  }, [source, view, bg]);

  const dims = source ? { w: source.w, h: source.h } : { w: 1, h: 1 };
  const update = useCallback((fn: (v: CropView) => CropView) => setView((v) => fn(v)), []);
  const zoomStep = (f: number) => update((v) => zoomBy(v, f, dims.w, dims.h, EDIT));

  // wheel must be non-passive to stop the page from scrolling while zooming
  useEffect(() => {
    const el = frame.current;
    if (!el || !source) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setView((v) => zoomBy(v, e.deltaY < 0 ? 1.1 : 1 / 1.1, source.w, source.h, EDIT));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [source]);

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = Math.hypot(a.x - b.x, a.y - b.y);
    }
  }
  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const prev = pointers.current.get(e.pointerId);
    if (!prev || !source) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const k = EDIT / rect.width;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch.current > 0 && d > 0) update((v) => zoomBy(v, d / pinch.current, source.w, source.h, EDIT));
      pinch.current = d;
    } else if (pointers.current.size === 1) {
      update((v) => panBy(v, (e.clientX - prev.x) * k, (e.clientY - prev.y) * k, source.w, source.h, EDIT));
    }
  }
  const onPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
    pinch.current = 0;
  };

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (!source) return;
    const step = (e.shiftKey ? PAN_STEP_FAST : PAN_STEP) * K;
    const move: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (move[e.key]) {
      e.preventDefault();
      update((v) => panBy(v, move[e.key][0], move[e.key][1], source.w, source.h, EDIT));
    } else if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      zoomStep(1.15);
    } else if (e.key === "-" || e.key === "_") {
      e.preventDefault();
      zoomStep(1 / 1.15);
    } else if (e.key === "0" || e.key === "Home") {
      e.preventDefault();
      update((v) => initialView(v.mode, source.w, source.h, v.rotation));
    }
  }

  async function finish() {
    if (!real.current) return;
    setBusy(true);
    try {
      const blob = await new Promise<Blob | null>((resolve) => real.current!.toBlob(resolve, "image/png"));
      if (!blob || !isValidServerIconPng(new Uint8Array(await blob.arrayBuffer()))) throw new IconError("encode");
      onDone(blob);
    } catch (e) {
      setError(e instanceof IconError ? e.code : "encode");
    } finally {
      setBusy(false);
    }
  }

  if (error) {
    return (
      <div className="space-y-3" data-testid="icon-cropper-error">
        <p role="alert" className="text-sm text-status-offline">{t(`panel.tools.icon.err.${error}`)}</p>
        <button className="btn-ghost btn-sm min-h-11 min-w-11" onClick={onCancel}>{t("panel.tools.icon.crop.another")}</button>
      </div>
    );
  }
  if (!source) return <p className="text-sm text-text-secondary" role="status">{t("panel.tools.icon.crop.loading")}</p>;

  const pct = Math.round(view.zoom * 100);
  const live = t("panel.tools.icon.crop.live", { zoom: pct, rot: view.rotation, mode: t(`panel.tools.icon.crop.${view.mode}`) });
  const modes: { id: CropMode; icon: typeof Maximize2 }[] = [{ id: "fill", icon: Maximize2 }, { id: "fit", icon: Minimize2 }];
  const iconBtn = "btn-ghost btn-sm min-h-11 min-w-11 inline-flex items-center gap-1";

  return (
    <div className="space-y-4" data-testid="icon-cropper">
      <div className="grid gap-4 md:grid-cols-[auto_1fr]">
        <div className="mx-auto w-full max-w-64">
          <div
            ref={frame}
            dir="ltr"
            tabIndex={0}
            role="group"
            aria-label={t("panel.tools.icon.crop.area")}
            aria-describedby="icon-crop-help"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerEnd}
            onPointerCancel={onPointerEnd}
            onLostPointerCapture={onPointerEnd}
            onKeyDown={onKeyDown}
            className="relative aspect-square w-full cursor-grab touch-none select-none overflow-hidden rounded-xl border border-border-strong bg-bg-elevated outline-none focus-visible:ring-2 focus-visible:ring-accent-fg active:cursor-grabbing"
          >
            <canvas ref={editor} width={EDIT} height={EDIT} className="absolute inset-0 h-full w-full" aria-hidden />
            <div className="pointer-events-none absolute inset-0 border border-text-primary/60" aria-hidden>
              <div className="absolute inset-y-0 start-1/3 border-s border-text-primary/30" />
              <div className="absolute inset-y-0 start-2/3 border-s border-text-primary/30" />
              <div className="absolute inset-x-0 top-1/3 border-t border-text-primary/30" />
              <div className="absolute inset-x-0 top-2/3 border-t border-text-primary/30" />
            </div>
          </div>
          <p id="icon-crop-help" className="mt-1 text-xs text-text-secondary">{t("panel.tools.icon.crop.help")}</p>
          <p className="sr-only" aria-live="polite" role="status">{live}</p>
        </div>

        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-end gap-4">
            <div>
              <span className="label">{t("panel.tools.icon.crop.trueSize")}</span>
              <canvas ref={real} width={ICON_SIZE} height={ICON_SIZE} className="h-16 w-16 rounded border border-border-subtle [image-rendering:pixelated]" aria-label={t("panel.tools.icon.crop.trueSize")} />
            </div>
            <div>
              <span className="label">{t("panel.tools.icon.crop.enlarged")}</span>
              <canvas ref={big} width={ICON_SIZE} height={ICON_SIZE} className="h-32 w-32 rounded border border-border-subtle [image-rendering:pixelated]" aria-hidden />
            </div>
          </div>

          <div role="group" aria-label={t("panel.tools.icon.crop.mode")} className="flex flex-wrap gap-1.5">
            {modes.map(({ id, icon: Icon }) => (
              <button key={id} aria-pressed={view.mode === id} className={cn(iconBtn, view.mode === id && "border-accent-primary/60 bg-accent-primary/15")} onClick={() => update((v) => switchMode(v, id, source.w, source.h))}>
                <Icon className="h-4 w-4" /> {t(`panel.tools.icon.crop.${id}`)}
              </button>
            ))}
          </div>
          <p className="text-xs text-text-secondary">{t(`panel.tools.icon.crop.${view.mode}.hint`)}</p>

          <div className="flex items-center gap-2">
            <button className={iconBtn} aria-label={t("panel.tools.icon.crop.zoomOut")} onClick={() => zoomStep(1 / 1.15)} disabled={view.zoom <= ZOOM_MIN}><ZoomOut className="h-4 w-4" /></button>
            <input
              type="range" min={ZOOM_MIN} max={ZOOM_MAX} step={0.05} value={view.zoom} className="min-h-11 min-w-0 flex-1 accent-accent-primary"
              aria-label={t("panel.tools.icon.crop.zoom")} aria-valuetext={`${pct}%`}
              onChange={(e) => update((v) => setZoom(v, Number(e.target.value), source.w, source.h, EDIT))}
            />
            <button className={iconBtn} aria-label={t("panel.tools.icon.crop.zoomIn")} onClick={() => zoomStep(1.15)} disabled={view.zoom >= ZOOM_MAX}><ZoomIn className="h-4 w-4" /></button>
            <span className="w-12 text-end text-xs text-text-secondary" dir="ltr">{pct}%</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="label !mb-0">{t("panel.tools.icon.crop.background")}</span>
            <div role="group" aria-label={t("panel.tools.icon.crop.background")} className="flex flex-wrap items-center gap-1.5">
              <button aria-pressed={bgMode === "transparent"} className={cn(iconBtn, bgMode === "transparent" && "border-accent-primary/60 bg-accent-primary/15")} onClick={() => setBgMode("transparent")}>{t("panel.tools.icon.crop.transparent")}</button>
              <button aria-pressed={bgMode === "color"} className={cn(iconBtn, bgMode === "color" && "border-accent-primary/60 bg-accent-primary/15")} onClick={() => setBgMode("color")}>{t("panel.tools.icon.crop.color")}</button>
              <input type="color" value={bgColor} onChange={(e) => { setBgColor(e.target.value); setBgMode("color"); }} className="h-11 w-11 rounded bg-transparent sm:h-9 sm:w-10" aria-label={t("panel.tools.icon.crop.colorPick")} />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button className={iconBtn} onClick={() => update((v) => rotateView(v, source.w, source.h, EDIT))}><RotateCw className="h-4 w-4" /> {t("panel.tools.icon.crop.rotate")}</button>
            <button className={iconBtn} onClick={() => update((v) => initialView(v.mode, source.w, source.h, 0))}><RefreshCcw className="h-4 w-4" /> {t("panel.tools.icon.crop.reset")}</button>
          </div>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary btn-sm min-h-11 min-w-11" disabled={busy} onClick={() => void finish()}><Check className="h-4 w-4" /> {t("panel.tools.icon.crop.use")}</button>
        <button className="btn-ghost btn-sm min-h-11 min-w-11" disabled={busy} onClick={onCancel}>{t("panel.tools.world.cancel")}</button>
      </div>
    </div>
  );
}
