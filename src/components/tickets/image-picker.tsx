"use client";

import { useEffect, useRef, useState } from "react";
import { ImagePlus, X } from "lucide-react";
import { ACCEPTED_IMAGE_TYPES, MAX_TICKET_IMAGES, MAX_TICKET_IMAGE_BYTES } from "@/lib/ticket-upload-limits";

/** Picks up to 5 PNG / JPG / WebP screenshots (5 MB each) and shows a small preview of each. */
export function ImagePicker({ files, onChange, compact }: { files: File[]; onChange: (f: File[]) => void; compact?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [urls, setUrls] = useState<string[]>([]);

  useEffect(() => {
    const next = files.map((f) => URL.createObjectURL(f));
    setUrls(next);
    return () => next.forEach((u) => URL.revokeObjectURL(u));
  }, [files]);

  function add(list: FileList | null) {
    if (!list?.length) return;
    const picked = Array.from(list);
    const bad = picked.find((f) => !(ACCEPTED_IMAGE_TYPES as readonly string[]).includes(f.type));
    if (bad) return setError(`${bad.name} is not a PNG, JPG or WebP image`);
    const big = picked.find((f) => f.size > MAX_TICKET_IMAGE_BYTES);
    if (big) return setError(`${big.name} is over 5 MB`);
    if (files.length + picked.length > MAX_TICKET_IMAGES) return setError(`You can attach up to ${MAX_TICKET_IMAGES} images`);
    setError(null);
    onChange([...files, ...picked]);
    if (input.current) input.current.value = "";
  }

  return (
    <div data-testid="image-picker">
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={(e) => add(e.target.files)} data-testid="image-input" />
      <div className="flex flex-wrap items-center gap-2">
        {urls.map((u, i) => (
          <div key={u} className="relative h-14 w-14 overflow-hidden rounded-lg border border-border-subtle">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={u} alt={files[i]?.name ?? "Selected image"} className="h-full w-full object-cover" />
            <button type="button" className="absolute right-0 top-0 rounded-bl-md bg-bg-canvas/70 p-0.5 text-text-primary hover:bg-status-offline/90" aria-label={`Remove ${files[i]?.name ?? "image"}`} onClick={() => onChange(files.filter((_, j) => j !== i))}>
              <X className="h-3 w-3" />
            </button>
          </div>
        ))}
        {files.length < MAX_TICKET_IMAGES && (
          <button type="button" className={compact ? "btn-ghost btn-sm" : "btn-ghost"} onClick={() => input.current?.click()}>
            <ImagePlus className="h-4 w-4" /> {files.length ? "Add more" : "Attach screenshots"}
          </button>
        )}
      </div>
      {!compact && <p className="mt-1.5 text-xs text-text-muted">PNG, JPG or WebP, up to 5 MB each, up to {MAX_TICKET_IMAGES} images.</p>}
      {error && <p role="alert" className="mt-1.5 text-xs text-status-offline">{error}</p>}
    </div>
  );
}

/** Sends the chosen images to a ticket. Resolves to an error message, or null when everything was saved. */
export async function uploadTicketImages(ticketId: number, files: File[]): Promise<string | null> {
  if (!files.length) return null;
  const form = new FormData();
  form.set("ticketId", String(ticketId));
  for (const f of files) form.append("files", f);
  try {
    const res = await fetch("/api/tickets/attachments", { method: "POST", body: form });
    if (res.ok) return null;
    const j = (await res.json().catch(() => ({}))) as { error?: string };
    return j.error ?? "Could not upload the images";
  } catch {
    return "Could not upload the images, check your connection";
  }
}
