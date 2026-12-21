"use client";

import { useRef, useState, type ReactNode } from "react";
import { UploadCloud } from "lucide-react";
import { cn } from "@/lib/utils";

/** Wraps a whole tool: dragging files anywhere over it lights up a glowing drop overlay. */
export function DropZone({ onFiles, label, disabled, children }: { onFiles: (files: File[]) => void; label: string; disabled?: boolean; children: ReactNode }) {
  const [over, setOver] = useState(false);
  const depth = useRef(0);
  const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes("Files");
  return (
    <div
      className="relative"
      data-testid="drop-zone"
      onDragEnter={(e) => {
        if (disabled || !hasFiles(e)) return;
        e.preventDefault();
        depth.current += 1;
        setOver(true);
      }}
      onDragOver={(e) => {
        if (!disabled && hasFiles(e)) e.preventDefault();
      }}
      onDragLeave={() => {
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setOver(false);
      }}
      onDrop={(e) => {
        if (disabled || !hasFiles(e)) return;
        e.preventDefault();
        depth.current = 0;
        setOver(false);
        onFiles(Array.from(e.dataTransfer.files));
      }}
    >
      {children}
      {over && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center rounded-2xl border-2 border-dashed border-emerald-400/70 bg-[#090A0E]/85 shadow-[0_0_48px_-6px_rgba(52,211,153,0.55),inset_0_0_36px_rgba(52,211,153,0.14)] backdrop-blur-sm" data-testid="drop-overlay" aria-hidden>
          <div className="flex flex-col items-center gap-2 px-4 text-center text-emerald-300">
            <UploadCloud className={cn("h-10 w-10", "motion-safe:animate-bounce")} />
            <span className="text-sm font-semibold">{label}</span>
          </div>
        </div>
      )}
    </div>
  );
}

export function ProgressBar({ pct, label }: { pct: number; label: string }) {
  return (
    <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={label} data-testid="upload-progress">
      <div className="mb-1 flex justify-between text-xs tabular-nums text-zinc-400"><span>{label}</span><span>{pct}%</span></div>
      <div className="h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-emerald-400 transition-[width] motion-reduce:transition-none" style={{ width: `${pct}%` }} /></div>
    </div>
  );
}
