/** Modrinth update detection by file hash (pure apart from the injected fetch — unit-tested). */

export type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

type MrVersion = { id: string; project_id: string; version_number: string; name?: string; files: { url: string; filename: string; primary: boolean; hashes: { sha1: string } }[] };

export type AddonUpdate = {
  file: string;
  sha1: string;
  project: string | null;
  current: string | null;
  latest: string | null;
  updateAvailable: boolean;
  download: { url: string; filename: string } | null;
};

const API = "https://api.modrinth.com/v2";
const HEADERS = { "Content-Type": "application/json", "User-Agent": "mc-hosting-panel/1.0 (update checker)" };

export async function checkModrinthUpdates(
  files: { file: string; sha1: string }[],
  loaders: string[],
  gameVersion: string | null,
  fetchImpl: FetchLike,
): Promise<AddonUpdate[]> {
  if (!files.length) return [];
  const hashes = files.map((f) => f.sha1);
  const [curRes, latestRes] = await Promise.all([
    fetchImpl(`${API}/version_files`, { method: "POST", headers: HEADERS, body: JSON.stringify({ hashes, algorithm: "sha1" }) }),
    fetchImpl(`${API}/version_files/update`, {
      method: "POST",
      headers: HEADERS,
      body: JSON.stringify({ hashes, algorithm: "sha1", loaders, ...(gameVersion ? { game_versions: [gameVersion] } : {}) }),
    }),
  ]);
  if (!curRes.ok || !latestRes.ok) throw new Error(`Modrinth answered ${curRes.ok ? latestRes.status : curRes.status}`);
  const current = (await curRes.json()) as Record<string, MrVersion>;
  const latest = (await latestRes.json()) as Record<string, MrVersion>;
  return files.map((f) => {
    const cur = current[f.sha1];
    const lat = latest[f.sha1];
    const latFile = lat ? (lat.files.find((x) => x.primary) ?? lat.files[0]) : null;
    const updateAvailable = !!(cur && lat && latFile && lat.id !== cur.id && latFile.hashes.sha1 !== f.sha1);
    return {
      file: f.file,
      sha1: f.sha1,
      project: cur?.project_id ?? null,
      current: cur?.version_number ?? null,
      latest: lat?.version_number ?? null,
      updateAvailable,
      download: updateAvailable && latFile ? { url: latFile.url, filename: latFile.filename } : null,
    };
  });
}

/** "paper-1.21.11-87.jar" → { version: "1.21.11", build: 87 } */
export function parsePaperJar(name: string): { version: string; build: number } | null {
  const m = name.match(/^paper-(\d+\.\d+(?:\.\d+)?)-(\d+)\.jar$/);
  return m ? { version: m[1], build: Number(m[2]) } : null;
}
