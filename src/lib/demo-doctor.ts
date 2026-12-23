/**
 * Pure state for the demo's Crash & log doctor: five sample logs, the finding the real diagnoser gives for each, and a
 * tiny apply/undo state machine. Nothing is sent anywhere; "applied" only changes what the demo shows.
 */
import { diagnoseLog, type Diagnosis } from "./log-diagnosis";

export type DoctorId = "oom" | "port" | "eula" | "plugin" | "chunk";
export const DOCTOR_IDS: readonly DoctorId[] = ["oom", "port", "eula", "plugin", "chunk"];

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
  plugin: {
    id: "plugin",
    diagnosisId: "plugin-version-mismatch",
    log: [
      "[10:22:11] [Server thread/INFO]: Loading 12 plugins...",
      "[10:22:12] [Server thread/ERROR]: Could not load 'plugins/OldShop-2.1.jar' in folder 'plugins'",
      "[10:22:12] [Server thread/ERROR]: org.bukkit.plugin.InvalidPluginException: Unsupported API version 1.21",
      "[10:22:12] [Server thread/ERROR]:     at org.bukkit.plugin.SimplePluginManager.loadPlugin(SimplePluginManager.java:219)",
      "[10:22:14] [Server thread/INFO]: Done preparing level \"world\"",
    ],
    fixedLog: [
      "[Demo] OldShop 2.4 (built for Minecraft 1.21) installed in place of OldShop 2.1 (demo only)",
      "[10:23:02] [Server thread/INFO]: [OldShop] Enabling OldShop v2.4",
      "[10:23:05] [Server thread/INFO]: Done (3.3s)! For help, type \"help\"",
    ],
  },
  chunk: {
    id: "chunk",
    diagnosisId: "corrupt-chunk",
    log: [
      "[14:05:29] [Server thread/INFO]: Preparing spawn area: 83%",
      "[14:05:31] [Worker-Main-3/ERROR]: Failed to load chunk [-61, 98]",
      "[14:05:31] [Worker-Main-3/ERROR]: Exception reading region file r.-2.3.mca",
      "[14:05:31] [Worker-Main-3/ERROR]: Caused by: java.util.zip.ZipException: incorrect header check",
      "[14:05:33] [Server thread/INFO]: Preparing spawn area: 84%",
    ],
    fixedLog: [
      "[Demo] World restored from the latest backup (demo only, nothing was changed)",
      "[14:06:12] [Server thread/INFO]: Preparing spawn area: 100%",
      "[14:06:14] [Server thread/INFO]: Done (3.0s)! For help, type \"help\"",
    ],
  },
};

/** Which fixes are applied. Plain object so it can live in React state. */
export type DoctorState = Record<DoctorId, boolean>;

export const initialDoctor = (): DoctorState => ({ oom: false, port: false, eula: false, plugin: false, chunk: false });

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
