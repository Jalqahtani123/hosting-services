import { cleanLine, diagnoseLog, type Diagnosis } from "./log-diagnosis";
import { translate, type Lang } from "./i18n-dict";

/**
 * What the watchdog stores in CrashEvent.detail and how the console banner reads it back (pure, client-safe).
 * New rows look like "[oom] <redacted log line>": a finding id from the diagnoser plus the line that proves it. Old rows hold one raw
 * log line, so everything is re-cleaned and re-diagnosed when it is shown. No schema change: it is still one short string.
 */

export const MAX_CRASH_DETAIL = 300;

/** Shown to the diagnoser when the runtime reports an out-of-memory kill, which leaves no line in the console. */
export const OOM_KILLED_LINE = "OOMKilled: the server was killed by the system for using more memory than it is allowed (exit code 137)";

/** Findings a crash can be tagged with, and the dictionary entry that names each one when the single stored line can't rebuild it. */
const TAG_TITLE: Record<string, string> = {
  oom: "dx.oom.t",
  "oom-killed": "dx.oom-killed.t",
  "java-version": "dx.java-version.tu",
  "port-in-use": "dx.port-in-use.t",
  eula: "dx.eula.t",
  "missing-dependency": "dx.missing-dependency.t0",
  "plugin-version-mismatch": "dx.plugin-version-mismatch.t0",
  "no-class-def": "dx.no-class-def.t",
  "class-not-found": "dx.class-not-found.t",
  "config-invalid": "dx.config-invalid.t0",
  "server-properties-invalid": "dx.server-properties-invalid.t0",
  "datapack-failed": "dx.datapack-failed.t0",
  "world-missing": "dx.world-missing.t",
  "world-corrupt": "dx.world-corrupt.t",
  "corrupt-chunk": "dx.corrupt-chunk.t",
  "startup-failed": "dx.startup-failed.t",
};

const RE_CANDIDATE = /error|exception|killed|requir|missing|fail|could not|cannot|unknown|corrupt|eula|bind|address|memory|exit|unsupported|invalid|depend|level\.dat|datapack|installed|not found|found/i;

/** A finding that can explain a crash: a real problem, not the lag counter. */
const explainsCrash = (d: Diagnosis): boolean => d.severity !== "info" && d.id !== "tick-lag";

/** The best crash cause in the log tail and the detail string to store (tagged, redacted, at most 300 characters), or null detail when there is nothing to say. */
export function buildCrashDetail(texts: string[], errorLine: string | null): { detail: string | null; best: Diagnosis | null } {
  const best = diagnoseLog(texts).find(explainsCrash) ?? null;
  if (best) {
    // the newest line that on its own still proves that finding, so the banner can rebuild it from the stored line.
    // Only lines that look like a problem are tried (newest 120), and a long line is also tried in windows, so a cause past
    // character 1000 is not lost. This costs a handful of single-line runs, not one per log line.
    const tried = texts.map((t) => t.slice(0, 2000)).filter((t) => RE_CANDIDATE.test(t)).slice(-120);
    for (let i = tried.length - 1; i >= 0; i--) {
      for (let k = 0; k < tried[i].length; k += 800) {
        const line = cleanLine(tried[i].slice(k, k + 1000));
        // the stored text is short, so keep the part of the line that still proves the finding
        for (let w = 0; line && w < line.length; w += 120) {
          const part = line.slice(w, w + MAX_CRASH_DETAIL - best.id.length - 4);
          if (diagnoseLog([part]).some((d) => d.id === best.id)) return { detail: `[${best.id}] ${part}`, best };
        }
      }
    }
    // the cause needs several lines (or is too buried): still tag it, the banner shows the cause's title
    const fallback = errorLine ? cleanLine(errorLine).slice(0, MAX_CRASH_DETAIL - best.id.length - 4) : "";
    return { detail: `[${best.id}] ${fallback || cleanLine(best.title)}`.slice(0, MAX_CRASH_DETAIL), best };
  }
  const plain = errorLine ? cleanLine(errorLine) : "";
  return { detail: plain ? plain.slice(0, MAX_CRASH_DETAIL) : null, best };
}

export type CrashView = { tag: string | null; line: string | null; finding: Diagnosis | null };

/** Reads a stored detail (new tagged rows and old raw rows alike). The line is always cleaned again; garbage in gives nulls, never a throw. */
export function resolveCrash(detail: string | null | undefined): CrashView {
  const raw = typeof detail === "string" ? detail.slice(0, 2000) : "";
  const m = raw.match(/^\[([a-z][a-z-]{1,40})\]\s+/);
  const tag = m && Object.hasOwn(TAG_TITLE, m[1]) ? m[1] : null;
  const line = cleanLine(tag && m ? raw.slice(m[0].length) : raw).slice(0, MAX_CRASH_DETAIL) || null;
  const found = line ? diagnoseLog([line]).filter(explainsCrash) : [];
  return { tag, line, finding: found.find((d) => d.id === tag) ?? found[0] ?? null };
}

/** The title of a tagged cause in the customer's language, for when the stored line alone can't rebuild the finding. */
export function tagTitle(lang: Lang, tag: string | null): string | null {
  return tag && Object.hasOwn(TAG_TITLE, tag) ? translate(lang, TAG_TITLE[tag]) : null;
}

/** A stored detail made safe to send to the browser (old raw rows are cleaned here too; the tag is kept). */
export function redactCrashDetail(detail: string | null | undefined): string | null {
  const { tag, line } = resolveCrash(detail);
  return line ? `${tag ? `[${tag}] ` : ""}${line}` : null;
}
