"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, RefreshCw, RotateCcw, Search } from "lucide-react";
import { queryGameRule, setGameRule } from "@/actions/gamerules";
import {
  GAME_RULES, INITIAL_RULE_STATE, READ_GAP_MS, READ_MAX_RULES, RULE_GROUPS, filterRules, gameRulesAvailability, reduceRule, ruleFamilyFor, ruleNames, validateRuleValue, versionKnown,
  type GameRule, type RuleEvent, type RuleGroupId, type RuleState, type RuleValue,
} from "@/lib/gamerules";
import { syncRule, type ConsoleLine, type SyncDeps } from "@/lib/gamerules-sync";
import { cn } from "@/lib/utils";
import { useT } from "@/components/i18n-provider";
import { useToast } from "@/components/ui/toast";
import { PanelCard } from "./tool-header";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function Switch({ checked, disabled, label, onChange }: { checked: boolean; disabled: boolean; label: string; onChange: (v: boolean) => void }) {
  return (
    <button
      role="switch"
      dir="ltr"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="group flex min-h-11 min-w-14 shrink-0 items-center justify-center disabled:opacity-50"
    >
      <span className={cn("relative h-6 w-11 rounded-full border border-border-strong transition-colors motion-reduce:transition-none", checked ? "bg-accent-primary" : "bg-bg-elevated")}>
        <span className={cn("absolute start-0.5 top-0.5 h-[18px] w-[18px] rounded-full bg-text-primary transition-transform motion-reduce:transition-none", checked && "translate-x-5")} />
      </span>
    </button>
  );
}

/** Grouped Minecraft game rules (Java). Reads each rule by sending `gamerule <name>` and parsing the server's own reply in the console log. */
export function GameRulesCard({ serverId, version, bedrock, proxy, running, canConsole, canView }: { serverId: string; version: string; bedrock: boolean; proxy: boolean; running: boolean; canConsole: boolean; canView: boolean }) {
  const { t, lang } = useT();
  const toast = useToast();
  const family = ruleFamilyFor(version);
  const availability = gameRulesAvailability({ bedrock, proxy, running, canConsole: canConsole && canView });
  const usable = availability === "ok";
  const [states, setStates] = useState<Record<string, RuleState>>({});
  const stateRef = useRef<Record<string, RuleState>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Set<RuleGroupId>>(new Set(["world"]));
  const [busy, setBusy] = useState<string | null>(null);
  const [live, setLive] = useState("");
  const cursor = useRef(-1);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  const stateOf = (r: GameRule) => states[r.id] ?? INITIAL_RULE_STATE;
  const logMode = useRef(true);
  const deps: SyncDeps = {
    query: (name) => queryGameRule(serverId, name),
    set: (name, value) => setGameRule(serverId, name, value),
    readLog: async () => {
      const res = await fetch(`/api/servers/${serverId}/console?since=${Math.max(cursor.current, 0)}`, { cache: "no-store" });
      if (!res.ok) throw new Error("console");
      const lines = (((await res.json()) as { lines?: ConsoleLine[] }).lines ?? []).filter((l) => l.ts > cursor.current);
      if (lines.length) cursor.current = lines[lines.length - 1].ts;
      return lines;
    },
    sleep,
    dispatch: (ev) => ruleEvent(ev),
    state: () => (stateRef.current[activeRule.current] ?? INITIAL_RULE_STATE),
    onError: (m) => toast("error", m),
    alive: () => alive.current,
    logMode: () => logMode.current,
    setLogMode: (on) => { logMode.current = on; },
  };
  const activeRule = useRef("");
  const ruleEvent = (ev: RuleEvent) => {
    const r = GAME_RULES.find((x) => x.id === activeRule.current)!;
    const next = reduceRule(stateRef.current[r.id] ?? INITIAL_RULE_STATE, ev, ruleNames(r, family));
    stateRef.current = { ...stateRef.current, [r.id]: next };
    setStates(stateRef.current);
  };
  const retryOnSilence = family === "modern" || !versionKnown(version);

  async function sync(rule: GameRule, value: RuleValue | null) {
    activeRule.current = rule.id;
    await syncRule(rule, family, retryOnSilence, value, deps);
    setDrafts((d) => { const n = { ...d }; delete n[rule.id]; return n; });
    if (value !== null) {
      const st = stateRef.current[rule.id];
      setLive(st?.status === "known" ? t("panel.tools.gr.applied", { name: rule.label[lang === "ar" ? "ar" : "en"] }) : t("panel.tools.gr.notApplied"));
    }
  }

  async function readAll() {
    setBusy("all");
    setLive(t("panel.tools.gr.reading"));
    let n = 0;
    try {
      for (const rule of GAME_RULES.slice(0, READ_MAX_RULES)) {
        if (!alive.current) return;
        if ((stateRef.current[rule.id] ?? INITIAL_RULE_STATE).status === "unsupported") continue;
        await sync(rule, null);
        n++;
        await sleep(READ_GAP_MS);
      }
      setLive(t("panel.tools.gr.readDone", { n }));
    } finally {
      if (alive.current) setBusy(null);
    }
  }

  async function one(rule: GameRule, value: RuleValue | null) {
    setBusy(rule.id);
    try {
      await sync(rule, value);
    } finally {
      if (alive.current) setBusy(null);
    }
  }

  const visible = useMemo(() => filterRules(GAME_RULES, query), [query]);
  const searching = query.trim() !== "";
  const toggle = (g: RuleGroupId) => setOpen((o) => { const n = new Set(o); if (!n.delete(g)) n.add(g); return n; });
  const word = (v: RuleValue) => (typeof v === "boolean" ? t(v ? "panel.tools.gr.on" : "panel.tools.gr.off") : String(v));

  if (availability === "bedrock") return null;

  const message = availability === "offline" ? t("panel.tools.gr.offline") : availability === "proxy" ? t("panel.tools.gr.proxy") : availability === "noPermission" ? t("panel.tools.gr.noPerm") : null;
  if (availability === "proxy" || availability === "noPermission") {
    return (
      <PanelCard className="space-y-1 lg:col-span-2">
        <h3 className="font-semibold text-text-primary">{t("panel.tools.gr.title")}</h3>
        <p className="text-sm text-text-secondary" data-testid="gamerules-locked">{message}</p>
      </PanelCard>
    );
  }

  return (
    <PanelCard className="space-y-4 lg:col-span-2">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-semibold text-text-primary">{t("panel.tools.gr.title")}</h3>
          <p className="mt-0.5 max-w-2xl text-sm text-text-secondary">{t("panel.tools.gr.sub")}</p>
        </div>
        <button className="btn-primary btn-sm min-h-11 min-w-11" disabled={!usable || busy !== null} onClick={() => void readAll()}>
          <RefreshCw className={cn("h-4 w-4", busy === "all" && "animate-spin motion-reduce:animate-none")} /> {busy === "all" ? t("panel.tools.gr.readingBtn") : t("panel.tools.gr.read")}
        </button>
      </div>
      {message && <p role="status" className="rounded-lg border border-border-subtle bg-bg-inset p-3 text-sm text-status-pending" data-testid="gamerules-offline">{message}</p>}
      <label className="relative block">
        <span className="sr-only">{t("panel.tools.gr.search")}</span>
        <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary" />
        <input className="input w-full ps-9" type="search" value={query} placeholder={t("panel.tools.gr.search")} onChange={(e) => setQuery(e.target.value)} />
      </label>
      <p className="sr-only" role="status" aria-live="polite">{live}</p>
      <div className="space-y-2">
        {RULE_GROUPS.map((g) => {
          const rules = visible.filter((r) => r.group === g.id);
          if (!rules.length) return null;
          const expanded = searching || open.has(g.id);
          return (
            <section key={g.id} className="rounded-xl border border-border-subtle">
              <h4>
                <button className="flex min-h-11 w-full items-center justify-between gap-2 px-3 text-start font-medium text-text-primary" aria-expanded={expanded} aria-controls={`gr-${g.id}`} onClick={() => toggle(g.id)}>
                  <span>{g.title[lang === "ar" ? "ar" : "en"]} <span className="text-xs text-text-secondary">({rules.length})</span></span>
                  <ChevronDown className={cn("h-4 w-4 transition-transform motion-reduce:transition-none", expanded && "rotate-180")} />
                </button>
              </h4>
              <ul id={`gr-${g.id}`} hidden={!expanded} className="divide-y divide-border-subtle border-t border-border-subtle">
                {rules.map((r) => {
                  const st = stateOf(r);
                  const names = ruleNames(r, family);
                  const known = st.status === "known" || (st.value !== undefined && st.status !== "unsupported");
                  const working = st.status === "reading" || st.status === "setting";
                  const off = !usable || busy !== null || st.status === "unsupported";
                  const label = r.label[lang === "ar" ? "ar" : "en"];
                  const draft = drafts[r.id] ?? (typeof st.value === "number" ? String(st.value) : "");
                  const valid = r.type.kind === "int" && validateRuleValue(r.type, draft).ok;
                  return (
                    <li key={r.id} className="space-y-1.5 p-3" aria-busy={working}>
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-text-primary">{label}</div>
                          <div className="text-xs text-text-secondary">{r.help[lang === "ar" ? "ar" : "en"]}</div>
                          <code dir="ltr" className="text-[11px] text-text-secondary">{names[Math.min(st.nameIdx, names.length - 1)]}</code>
                        </div>
                        {r.type.kind === "boolean" && (
                          <Switch checked={st.value === true} disabled={off || !known} label={label} onChange={(v) => void one(r, v)} />
                        )}
                      </div>
                      {r.type.kind === "int" && (
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            dir="ltr" type="number" inputMode="numeric" min={r.type.min} max={r.type.max} step={1} className="input w-28" aria-label={label}
                            aria-invalid={draft !== "" && !valid} disabled={off || !known} value={draft}
                            onChange={(e) => setDrafts((d) => ({ ...d, [r.id]: e.target.value }))}
                          />
                          <button className="btn-ghost btn-sm min-h-11 min-w-11" disabled={off || !known || !valid || Number(draft) === st.value} onClick={() => void one(r, Number(draft))}>{t("panel.tools.gr.set")}</button>
                          <span dir="ltr" className={cn("text-xs", draft !== "" && !valid ? "text-status-offline" : "text-text-secondary")}>{r.type.min}–{r.type.max}</span>
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className={cn(st.status === "unsupported" || st.status === "failed" || st.status === "timeout" ? "text-status-pending" : "text-text-secondary")} data-state={st.status}>
                          {st.status === "unsupported" ? t("panel.tools.gr.unsupported")
                            : st.status === "timeout" ? t("panel.tools.gr.timeout")
                            : st.status === "failed" ? t("panel.tools.gr.failed")
                            : working ? t("panel.tools.gr.working")
                            : known ? <>{t("panel.tools.gr.current")}: <bdi dir="ltr">{word(st.value as RuleValue)}</bdi></>
                            : t("panel.tools.gr.unknownValue")}
                        </span>
                        {st.status !== "unsupported" && (
                          <button className="btn-ghost btn-sm min-h-11 min-w-11" disabled={!usable || busy !== null} onClick={() => void one(r, null)} aria-label={`${t("panel.tools.gr.readOne")}: ${label}`}>
                            <RefreshCw className="h-3.5 w-3.5" /> {t("panel.tools.gr.readOne")}
                          </button>
                        )}
                        {known && st.value !== r.default && st.status !== "unsupported" && (
                          <button className="btn-ghost btn-sm min-h-11 min-w-11" disabled={off} onClick={() => void one(r, r.default)}>
                            <RotateCcw className="h-3.5 w-3.5" /> {t("panel.tools.gr.reset")} (<bdi dir="ltr">{word(r.default)}</bdi>)
                          </button>
                        )}
                        {!known && st.status !== "unsupported" && <span className="text-text-secondary">{t("panel.tools.gr.default")}: <bdi dir="ltr">{word(r.default)}</bdi></span>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
        {visible.length === 0 && <p className="text-sm text-text-secondary">{t("panel.tools.gr.none")}</p>}
      </div>
      <p className="text-xs text-text-secondary">{t("panel.tools.gr.note")}</p>
    </PanelCard>
  );
}
