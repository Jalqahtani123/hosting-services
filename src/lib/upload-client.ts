import { CHUNK_SIZE_BYTES, describeUploadFailure } from "./upload-rules";

export type UploadResult = { ok: boolean; error?: string; overwritten?: string[] };

const REQUEST_TIMEOUT_MS = 10 * 60 * 1000;
const CHUNK_RETRIES = 3;

type Raw = { status: number; body: string; network: boolean };

/** One XHR (fetch can't report upload progress). Never throws: network errors and timeouts come back as status 0. */
function send(method: string, url: string, body: XMLHttpRequestBodyInit, onProgress?: (loaded: number, total: number) => void, headers?: Record<string, string>): Promise<Raw> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    xhr.timeout = REQUEST_TIMEOUT_MS;
    for (const [k, v] of Object.entries(headers ?? {})) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(e.loaded, e.total);
    };
    xhr.onerror = () => resolve({ status: 0, body: "", network: true });
    xhr.ontimeout = () => resolve({ status: 0, body: "", network: true });
    xhr.onabort = () => resolve({ status: 0, body: "", network: true });
    xhr.onload = () => resolve({ status: xhr.status, body: xhr.responseText ?? "", network: false });
    xhr.send(body);
  });
}

function parse(raw: Raw): UploadResult {
  if (raw.status >= 200 && raw.status < 300) {
    try {
      const j = JSON.parse(raw.body) as { overwritten?: unknown };
      return { ok: true, overwritten: Array.isArray(j.overwritten) ? j.overwritten.map(String) : [] };
    } catch {
      return { ok: true, overwritten: [] }; // a 2xx we can't read still means the server accepted it
    }
  }
  return { ok: false, error: describeUploadFailure(raw.status, raw.body) };
}

/** Browser-side multipart upload with a progress callback (0-100). Safe against HTML error pages from a proxy. */
export async function uploadWithProgress(url: string, form: FormData, onProgress: (pct: number) => void): Promise<UploadResult> {
  const raw = await send("POST", url, form, (l, t) => onProgress(Math.round((l / t) * 100)));
  return parse(raw);
}

const json = (o: unknown) => JSON.stringify(o);
const JSON_HEADERS = { "Content-Type": "application/json" };

/**
 * Sends one big file as ~8 MB pieces to `<base>/chunk` (init, PUT each piece with retries, complete).
 * `onProgress` gets the fraction (0-1) of bytes sent. Resolves with the server's overwrite report.
 */
export async function uploadChunked(
  base: string,
  file: File,
  opts: { dir: string; extract: boolean; path?: string },
  onProgress: (fraction: number) => void,
): Promise<UploadResult> {
  const url = `${base}/chunk`;
  const total = Math.max(1, Math.ceil(file.size / CHUNK_SIZE_BYTES));
  const init = await send("POST", url, json({ action: "init", dir: opts.dir, name: file.name, path: opts.path ?? "", size: file.size, total, extract: opts.extract }), undefined, JSON_HEADERS);
  const started = parse(init);
  if (!started.ok) return started;
  const uploadId = (JSON.parse(init.body) as { uploadId?: string }).uploadId;
  if (!uploadId) return { ok: false, error: "Upload could not be started" };

  // A closed tab or navigation mid-upload frees the server-side slot right away.
  const onHide = () => {
    if (typeof navigator !== "undefined" && navigator.sendBeacon) navigator.sendBeacon(url, new Blob([json({ action: "abort", uploadId })], { type: "application/json" }));
  };
  if (typeof window !== "undefined") window.addEventListener("pagehide", onHide);
  try {
    const res = await sendPieces(url, uploadId, file, total, onProgress);
    if (!res.ok) await abortUpload(url, uploadId);
    return res;
  } catch (err) {
    await abortUpload(url, uploadId);
    throw err;
  } finally {
    if (typeof window !== "undefined") window.removeEventListener("pagehide", onHide);
  }
}

/** Best-effort: tells the server to drop a staged upload so it stops holding a slot. Never throws, gives up after 5 s. */
export async function abortUpload(chunkUrl: string, uploadId: string): Promise<void> {
  try {
    await fetch(chunkUrl, { method: "POST", headers: JSON_HEADERS, body: json({ action: "abort", uploadId }), keepalive: true, signal: AbortSignal.timeout(5000) });
  } catch {
    /* the server expires abandoned uploads on its own */
  }
}

async function sendPieces(url: string, uploadId: string, file: File, total: number, onProgress: (fraction: number) => void): Promise<UploadResult> {
  let sent = 0;
  for (let i = 0; i < total; i++) {
    const piece = file.slice(i * CHUNK_SIZE_BYTES, (i + 1) * CHUNK_SIZE_BYTES);
    let last: UploadResult = { ok: false };
    for (let attempt = 0; attempt <= CHUNK_RETRIES; attempt++) {
      const raw = await send("PUT", `${url}?uploadId=${uploadId}&index=${i}`, piece, (l) => onProgress(Math.min(1, (sent + l) / Math.max(1, file.size))), { "Content-Type": "application/octet-stream" });
      last = parse(raw);
      if (last.ok) break;
      // Retry only what can be transient: network, timeouts, proxy 5xx. A 4xx from the server is final.
      if (!(raw.network || raw.status >= 500)) return last;
      await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
    }
    if (!last.ok) return { ok: false, error: `${last.error ?? "Upload failed"} (chunk ${i + 1} of ${total})` };
    sent += piece.size;
    onProgress(Math.min(1, sent / Math.max(1, file.size)));
  }
  const done = await send("POST", url, json({ action: "complete", uploadId }), undefined, JSON_HEADERS);
  return parse(done);
}
