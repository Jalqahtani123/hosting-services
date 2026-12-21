/** Pure upload rules shared by the browser and the upload routes (no Node or DOM imports). */

/** Files larger than this are sent in pieces so no single request hits a proxy body cap (Cloudflare Tunnel: ~100 MB). */
export const CHUNK_THRESHOLD_BYTES = 50 * 1024 * 1024;
/** Size of one piece. Well below the proxy cap, large enough to keep the request count small. */
export const CHUNK_SIZE_BYTES = 8 * 1024 * 1024;
/** The server refuses any single piece bigger than this. */
export const CHUNK_MAX_BYTES = 16 * 1024 * 1024;
/** Total size of the small files batched into one multipart request. */
export const BATCH_MAX_BYTES = 40 * 1024 * 1024;

/** Names the OS or Minecraft tooling treats specially. Everything else (every extension, none at all) is allowed. */
const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;

/** Returns an error message for a bad single file name (no folders in it), or null when fine. */
export function checkUploadName(name: unknown): string | null {
  if (typeof name !== "string" || !name.trim()) return "Invalid file name";
  if (/[\0\r\n]/.test(name)) return "Invalid file name";
  if (name.includes("/") || name.includes("\\")) return "Invalid file name: folders are not allowed in a file name";
  if (name === "." || name === "..") return "Invalid file name";
  if (name.length > 255) return "File name is too long";
  if (RESERVED.test(name)) return `"${name}" is a reserved name, rename the file`;
  if (/[. ]$/.test(name)) return "File names cannot end in a dot or space";
  return null;
}

/** Human message for a failed upload request, whatever the proxy or network returned. */
export function describeUploadFailure(status: number, body: string): string {
  let fromJson: string | undefined;
  try {
    const parsed = JSON.parse(body) as { error?: unknown };
    if (typeof parsed.error === "string" && parsed.error) fromJson = parsed.error;
  } catch {
    /* not JSON: a proxy page */
  }
  if (fromJson) return fromJson;
  if (status === 413) return "Too large for one browser upload through the proxy. Large files are sent in chunks automatically, if this keeps happening use SFTP.";
  if (status === 502 || status === 503 || status === 504 || status === 524) return "The panel did not answer in time (proxy error). Try again, or use SFTP for very large files.";
  if (status === 401) return "Your session expired, sign in again and retry";
  if (status === 403) return "You do not have permission to upload here";
  if (status === 0) return "Upload failed, check your connection";
  return `Upload failed (HTTP ${status})`;
}
