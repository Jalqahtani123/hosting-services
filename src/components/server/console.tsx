"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDownToLine, Send, Trash2 } from "lucide-react";
import { useToast } from "@/components/ui/toast";
import { QUICK_COMMANDS } from "@/lib/minecraft";
import { cn } from "@/lib/utils";
import { LEVEL_CLASS, useConsole } from "./hooks";

export function ConsolePanel({ serverId, canSend }: { serverId: string; canSend: boolean }) {
  const { lines, error, send } = useConsole(serverId);
  const toast = useToast();
  const [cmd, setCmd] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const [hIndex, setHIndex] = useState(-1);
  const [follow, setFollow] = useState(true);
  const [cleared, setCleared] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (follow && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lines, follow]);

  async function submit(command: string) {
    const c = command.trim();
    if (!c) return;
    const r = await send(c);
    if (!r.ok) toast("error", r.error ?? "Command failed");
    setHistory((h) => [c, ...h.filter((x) => x !== c)].slice(0, 50));
    setHIndex(-1);
    setCmd("");
  }

  const visible = lines.filter((l) => l.ts > cleared);
  return (
    <div className="card overflow-hidden">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-2 text-xs text-zinc-400">
        <span>Live console · {visible.length} lines</span>
        <div className="flex gap-1">
          <button onClick={() => setFollow((f) => !f)} className={cn("rounded px-2 py-1", follow ? "bg-brand/20 text-brand" : "hover:bg-white/10")} title="Auto-scroll">
            <ArrowDownToLine className="h-3.5 w-3.5" />
          </button>
          <button onClick={() => setCleared(lines[lines.length - 1]?.ts ?? Date.now())} className="rounded px-2 py-1 hover:bg-white/10" title="Clear view">
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      <div
        ref={box}
        onScroll={(e) => {
          const el = e.currentTarget;
          setFollow(el.scrollHeight - el.scrollTop - el.clientHeight < 40);
        }}
        className="h-[28rem] overflow-y-auto bg-black/70 p-4 font-mono text-xs leading-relaxed scrollbar-thin"
        onClick={() => input.current?.focus()}
      >
        {visible.map((l, i) => (
          <div key={`${l.ts}-${i}`} className={cn("whitespace-pre-wrap break-all", LEVEL_CLASS[l.level])}>
            {l.text}
          </div>
        ))}
        {error && <div className="text-red-400">[panel] {error}</div>}
        {!visible.length && !error && <div className="text-zinc-600">No output yet — start the server to see logs.</div>}
      </div>
      {canSend && (
        <div className="space-y-2 border-t border-white/10 p-3">
          <div className="flex flex-wrap gap-1.5">
            {QUICK_COMMANDS.map((q) => (
              <button
                key={q.label}
                className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 font-mono text-xs text-zinc-200 hover:border-brand hover:text-brand"
                onClick={() => {
                  if (q.needsArg) {
                    setCmd(q.command);
                    input.current?.focus();
                  } else void submit(q.command);
                }}
              >
                {q.label}
              </button>
            ))}
          </div>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void submit(cmd);
            }}
          >
            <span className="flex items-center font-mono text-brand">&gt;</span>
            <input
              ref={input}
              className="input font-mono"
              value={cmd}
              onChange={(e) => setCmd(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "ArrowUp" && history.length) {
                  e.preventDefault();
                  const i = Math.min(history.length - 1, hIndex + 1);
                  setHIndex(i);
                  setCmd(history[i]);
                } else if (e.key === "ArrowDown") {
                  e.preventDefault();
                  const i = hIndex - 1;
                  setHIndex(Math.max(-1, i));
                  setCmd(i >= 0 ? history[i] : "");
                }
              }}
              placeholder="Type a command (↑/↓ for history)"
              aria-label="Console command"
              autoComplete="off"
            />
            <button className="btn-primary"><Send className="h-4 w-4" /></button>
          </form>
        </div>
      )}
    </div>
  );
}
