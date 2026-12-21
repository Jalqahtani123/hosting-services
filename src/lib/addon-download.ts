import "server-only";
import { createHash } from "node:crypto";
import { ALLOWED_DOWNLOAD_HOSTS, checkDownloadUrl } from "./addon-sources";

/** Downloads from the allow-listed add-on hosts only: every redirect hop is re-checked, size and extension are capped. */

export const UA = "mc-hosting-panel/1.0 (self-hosted Minecraft panel)";

export type Downloaded = { data: Buffer | null; sha1: string; bytes: number };

export async function guardedDownload(
  input: string,
  opts: { exts: readonly string[]; maxBytes: number; keep?: boolean; hosts?: ReadonlySet<string>; headers?: Record<string, string> },
): Promise<Downloaded> {
  let url = input;
  for (let hop = 0; hop <= 4; hop++) {
    const verdict = checkDownloadUrl(url, hop === 0 ? opts.exts : [""], opts.hosts ?? ALLOWED_DOWNLOAD_HOSTS);
    if (!verdict.ok) throw new Error(verdict.reason);
    const res = await fetch(verdict.url, { headers: { "User-Agent": UA, ...opts.headers }, redirect: "manual", signal: AbortSignal.timeout(120_000) });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      url = new URL(res.headers.get("location")!, verdict.url).toString();
      continue;
    }
    if (!res.ok || !res.body) throw new Error(`Download failed (${res.status})`);
    if (Number(res.headers.get("content-length") ?? 0) > opts.maxBytes) throw new Error(`That file is larger than ${Math.round(opts.maxBytes / 1024 / 1024)} MB`);
    const hash = createHash("sha1");
    const chunks: Buffer[] = [];
    let bytes = 0;
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > opts.maxBytes) {
        await reader.cancel();
        throw new Error(`That file is larger than ${Math.round(opts.maxBytes / 1024 / 1024)} MB`);
      }
      hash.update(value);
      if (opts.keep !== false) chunks.push(Buffer.from(value));
    }
    return { data: opts.keep === false ? null : Buffer.concat(chunks), sha1: hash.digest("hex"), bytes };
  }
  throw new Error("Too many redirects");
}
