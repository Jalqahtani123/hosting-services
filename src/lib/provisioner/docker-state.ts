import type { ServerStatus } from "@prisma/client";

/** The part of Docker's container inspect that decides what a server is doing. */
export type DockerState = { Status: string; Running: boolean; StartedAt: string; ExitCode: number; OOMKilled: boolean };

/**
 * Docker status -> server status. Exit 137 (kill) and 143 (stop) are a normal stop, unless `OOMKilled` says the kernel killed the
 * container for using too much memory. A non-zero exit while Docker is restarting the container is a crash loop; the watchdog
 * (3 restarts in 10 minutes) is what stops it, nothing here restarts anything.
 */
export function mapState(st: DockerState): ServerStatus {
  switch (st.Status) {
    case "running":
      return "RUNNING";
    case "restarting":
      return st.ExitCode !== 0 ? "CRASHED" : "STARTING";
    case "created":
    case "exited":
      return st.ExitCode !== 0 && ((st.ExitCode !== 143 && st.ExitCode !== 137) || st.OOMKilled) ? "CRASHED" : "STOPPED";
    case "dead":
      return "CRASHED";
    default:
      return "STOPPED";
  }
}

/** Docker can leave OOMKilled set after a memory event the process survived, so it only counts for a container that is not running. */
export const oomKilledWhileStopped = (st: DockerState): boolean => !st.Running && st.OOMKilled;

/** The state a deliberate Start / Stop / Restart / Kill reports: the user's own action is never a memory crash, whatever flag Docker left. */
export const mapPowerState = (st: DockerState): ServerStatus => mapState({ ...st, OOMKilled: false });
