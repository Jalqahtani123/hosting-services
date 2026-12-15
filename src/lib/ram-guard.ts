import "server-only";
import os from "node:os";
import { ramGuardTripped } from "./host-stats";

/** Free RAM in bytes right now (os.freemem). */
export function hostFreeMemBytes(): number {
  return os.freemem();
}

/** True when new orders must pause because the host has less free RAM than the admin floor. */
export function ramGuardActive(minFreeGb: number, freeMem: number = hostFreeMemBytes()): boolean {
  return ramGuardTripped(minFreeGb, freeMem);
}
