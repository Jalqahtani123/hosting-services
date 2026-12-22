/**
 * Pure state for the demo's Crash & log doctor: three sample logs, the finding the real diagnoser gives for each, and a
 * tiny apply/undo state machine. Nothing is sent anywhere; "applied" only changes what the demo shows.
 */
import { diagnoseLog, type Diagnosis } from "./log-diagnosis";

export type DoctorId = "oom" | "port" | "eula";
export const DOCTOR_IDS: readonly DoctorId[] = ["oom", "port", "eula"];

export type DoctorSample = {
  id: DoctorId;
  /** the diagnosis id log-diagnosis.ts must report for this log */
  diagnosisId: string;
  log: string[];
  /** lines the console shows once the fix is applied */
  fixedLog: string[];
};

export const DOCTOR_SAMPLES: Record<DoctorId, DoctorSample> = {
  oom: {
    id: "oom",
    diagnosisId: "oom",
    log: [
      "[12:41:07] [Server thread/WARN]: Can't keep up! Is the server overloaded? Running 4213ms behind",
      "[12:41:09] [Server thread/ERROR]: Exception in thread \"Server thread\"",
      "[12:41:09] [Server thread/ERROR]: java.lang.OutOfMemoryError: Java heap space",
      "[12:41:09] [Server thread/ERROR]:     at net.minecraft.world.level.chunk.LevelChunk.<init>(LevelChunk.java:112)",
      "[12:41:10] [Server thread/INFO]: Stopping server",
    ],
    fixedLog: [
      "[Demo] Memory raised from 6 GB to 8 GB (demo only, nothing is billed)",
      "[12:42:31] [Server thread/INFO]: Done (3.4s)! For help, type \"help\"",
    ],
  },
  port: {
    id: "port",
    diagnosisId: "port-in-use",
    log: [
      "[09:15:02] [Server thread/INFO]: Starting minecraft server version 1.21.4",
      "[09:15:03] [Server thread/INFO]: Starting Minecraft server on *:25601",
      "[09:15:03] [Server thread/ERROR]: **** FAILED TO BIND TO PORT!",
      "[09:15:03] [Server thread/ERROR]: The exception was: java.net.BindException: Address already in use",
      "[09:15:03] [Server thread/ERROR]: Perhaps a server is already running on that port?",
    ],
    fixedLog: [
      "[Demo] Old process stopped and port 25601 released",
      "[09:16:20] [Server thread/INFO]: Starting Minecraft server on *:25601",
      "[09:16:23] [Server thread/INFO]: Done (3.1s)! For help, type \"help\"",
    ],
  },
  eula: {
    id: "eula",
    diagnosisId: "eula",
    log: [
      "[18:02:44] [ServerMain/INFO]: Loading libraries, please wait...",
      "[18:02:46] [ServerMain/INFO]: Environment: Environment[sessionHost=https://sessionserver.mojang.com]",
      "[18:02:47] [Server thread/INFO]: Starting minecraft server version 1.21.4",
      "[18:02:47] [Server thread/INFO]: You need to agree to the EULA in order to run the server. Go to eula.txt for more info.",
    ],
    fixedLog: [
      "[Demo] eula.txt: eula=false changed to eula=true",
      "[18:03:10] [Server thread/INFO]: Done (3.2s)! For help, type \"help\"",
    ],
  },
};

/** Which fixes are applied. Plain object so it can live in React state. */
export type DoctorState = Record<DoctorId, boolean>;

export const initialDoctor = (): DoctorState => ({ oom: false, port: false, eula: false });

export const applyDoctorFix = (s: DoctorState, id: DoctorId): DoctorState => (s[id] ? s : { ...s, [id]: true });
export const undoDoctorFix = (s: DoctorState, id: DoctorId): DoctorState => (s[id] ? { ...s, [id]: false } : s);

/** What the log box shows: the crash lines, plus the post-fix lines once the fix is applied. */
export function doctorLog(id: DoctorId, applied: boolean): string[] {
  const sample = DOCTOR_SAMPLES[id];
  return applied ? [...sample.log, ...sample.fixedLog] : sample.log;
}

/** The finding the real log doctor reports for the crash lines of a sample. */
export function diagnoseSample(id: DoctorId): Diagnosis | null {
  return diagnoseLog(DOCTOR_SAMPLES[id].log)[0] ?? null;
}
