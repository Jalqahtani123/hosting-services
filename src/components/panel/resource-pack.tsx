"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, Package, Trash2 } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Toggle } from "@/components/ui/primitives";
import { getResourcePack, removeResourcePack, saveResourcePack } from "@/actions/tools";
import { PROMPT_MAX, type ResourcePackState } from "@/lib/resource-pack";
import { PanelCard, ToolHeader } from "./tool-header";

/** Resource Pack: a link to a .zip that every player downloads automatically when they join. */
export function ResourcePackTool({ serverId, canEdit }: { serverId: string; canEdit: boolean }) {
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const [current, setCurrent] = useState<ResourcePackState | null | undefined>(undefined);
  const [url, setUrl] = useState("");
  const [required, setRequired] = useState(false);
  const [prompt, setPrompt] = useState("");

  useEffect(() => {
    void getResourcePack(serverId).then((r) => {
      const v = r.ok ? (r.data ?? null) : null;
      setCurrent(v && v.url ? v : null);
      if (v?.url) {
        setUrl(v.url);
        setRequired(v.required);
        setPrompt(v.prompt);
      }
    });
  }, [serverId]);

  async function save() {
    const r = await run(() => saveResourcePack(serverId, { url, required, prompt }), { refresh: false });
    if (r.ok && r.data) {
      setCurrent(r.data);
      setUrl(r.data.url);
    }
  }

  async function remove() {
    if (!(await confirm({ title: "Remove the resource pack?", body: "Players will stop downloading it the next time they join after a restart.", confirmLabel: "Remove" }))) return;
    const r = await run(() => removeResourcePack(serverId), { refresh: false });
    if (r.ok) {
      setCurrent(null);
      setUrl("");
      setRequired(false);
      setPrompt("");
    }
  }

  return (
    <div className="space-y-5">
      <ToolHeader icon={<Package className="h-5 w-5" />} title="Resource Pack">
        A resource pack changes how the game looks and sounds. Give us a link to your .zip and every player gets it automatically when they join, nothing to install by hand.
      </ToolHeader>
      {current === undefined ? (
        <div className="h-40 animate-pulse motion-reduce:animate-none rounded-2xl bg-white/5" />
      ) : (
        <>
          {current && (
            <PanelCard className="flex flex-wrap items-start justify-between gap-3" >
              <div className="min-w-0 space-y-1" data-testid="pack-current">
                <div className="flex items-center gap-2 font-semibold text-white"><CheckCircle2 className="h-4 w-4 text-ice" /> Resource pack is set</div>
                <div className="truncate font-mono text-xs text-zinc-300" title={current.url}>{current.url}</div>
                <div className="text-xs text-zinc-400">
                  {current.required ? "Players must accept it to join" : "Players can choose to skip it"} · fingerprint {current.sha1.slice(0, 10)}…
                </div>
              </div>
              {canEdit && (
                <button className="btn-ghost btn-sm text-red-300" disabled={pending} onClick={() => void remove()} data-testid="pack-remove"><Trash2 className="h-3.5 w-3.5" /> Remove</button>
              )}
            </PanelCard>
          )}
          <PanelCard className="space-y-4">
            <h3 className="font-semibold text-white">{current ? "Change the pack" : "Add a resource pack"}</h3>
            <label className="block">
              <span className="label">Link to the .zip file</span>
              <input className="input font-mono text-sm" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/my-pack.zip" disabled={!canEdit || pending} data-testid="pack-url" inputMode="url" autoComplete="off" spellCheck={false} />
              <span className="mt-1 block text-xs text-zinc-500">We check the link works and fingerprint the file for you. Dropbox, GitHub and Google Drive share links are converted automatically.</span>
            </label>
            <div className="flex items-center justify-between gap-3 rounded-xl border border-line px-3 py-2.5">
              <span>
                <span className="block text-sm text-zinc-200">Require players to use it</span>
                <span className="block text-xs text-zinc-500">Players who decline are removed from the server.</span>
              </span>
              <Toggle checked={required} onChange={setRequired} />
            </div>
            <label className="block">
              <span className="label flex justify-between">Message shown to players (optional)<span className="normal-case tracking-normal text-zinc-500">{prompt.length} / {PROMPT_MAX}</span></span>
              <input className="input" value={prompt} maxLength={PROMPT_MAX} onChange={(e) => setPrompt(e.target.value)} placeholder="Our custom textures make the server feel unique" disabled={!canEdit || pending} />
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <button className="btn-primary" disabled={!canEdit || pending || !url.trim()} onClick={() => void save()} data-testid="pack-save">
                {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Package className="h-4 w-4" />} {pending ? "Checking the file…" : "Check & save"}
              </button>
              <span className="text-xs text-zinc-500">Restart the server afterwards. Big packs can take a minute to check.</span>
            </div>
            {!canEdit && <p className="text-xs text-zinc-500">You don&apos;t have permission to change this.</p>}
          </PanelCard>
          <PanelCard className="space-y-2 text-sm text-zinc-300">
            <h3 className="font-semibold text-white">Where do I put my pack online?</h3>
            <ul className="list-disc space-y-1 ps-5 text-zinc-400">
              <li>Upload the .zip to <b className="text-zinc-200">GitHub</b> (a release or the repository), <b className="text-zinc-200">Dropbox</b> or <b className="text-zinc-200">Google Drive</b>, set it to public, and paste the share link above.</li>
              <li>Keep it under 250 MB, Minecraft refuses bigger packs. Smaller packs load faster for your players.</li>
              <li>When you update the pack, paste the link again and press <b className="text-zinc-200">Check &amp; save</b> so players get the new version.</li>
            </ul>
          </PanelCard>
        </>
      )}
    </div>
  );
}
