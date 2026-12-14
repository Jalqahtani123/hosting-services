import "server-only";
import fs from "node:fs";
import path from "node:path";
import { serversRoot } from "./paths";

let cache: { at: number; value: HostDisk | null } | null = null;
export type HostDisk = { freeGb: number; totalGb: number; path: string };

/** Free / total space on the volume holding server data (ZimaOS host disk when bind-mounted). Cached for 30 s. */
export function hostDisk(now = Date.now()): HostDisk | null {
  if (cache && now - cache.at < 30_000) return cache.value;
  let value: HostDisk | null = null;
  let dir = serversRoot();
  for (let i = 0; i < 6 && !value; i++) {
    try {
      const st = fs.statfsSync(dir);
      value = { freeGb: Math.floor((st.bavail * st.bsize) / 1024 ** 3), totalGb: Math.floor((st.blocks * st.bsize) / 1024 ** 3), path: dir };
    } catch {
      const up = path.dirname(dir);
      if (up === dir) break;
      dir = up;
    }
  }
  cache = { at: now, value };
  return value;
}

/** True when new orders must pause (free disk below the admin floor). Unknown disk → never blocks. */
export function diskGuardTripped(minGb: number, disk = hostDisk()): boolean {
  return !!disk && minGb > 0 && disk.freeGb < minGb;
}
