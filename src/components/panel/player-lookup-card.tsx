"use client";

import { useState } from "react";
import { Loader2, Search } from "lucide-react";
import { CopyButton } from "@/components/ui/primitives";
import { useAction } from "@/components/ui/use-action";
import { lookupPlayer, type PlayerProfile } from "@/actions/tools";
import { isValidMcName, skinHeadUrl } from "@/lib/player-lookup";
import { useT } from "@/components/i18n-provider";
import { useImageOk } from "./use-image-ok";
import { PanelCard } from "./tool-header";

function Head({ uuid, name }: { uuid: string; name: string }) {
  const src = skinHeadUrl(uuid, 64) ?? "";
  const img = useImageOk(src);
  if (!src || !img.ok) return <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-bg-elevated text-xl font-semibold text-accent-fg">{name.slice(0, 1).toUpperCase()}</span>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img ref={img.ref} src={src} alt="" width={64} height={64} onError={img.onError} referrerPolicy="no-referrer" className="h-16 w-16 shrink-0 rounded-xl bg-bg-elevated [image-rendering:pixelated]" />;
}

/** Java player lookup: real UUID from Mojang, the offline (cracked) UUID, and the skin head, each with a copy button. */
export function PlayerLookupCard({ serverId }: { serverId: string }) {
  const { t } = useT();
  const { run, pending } = useAction();
  const [name, setName] = useState("");
  const [profile, setProfile] = useState<PlayerProfile | null>(null);
  const typed = name.trim();
  const valid = isValidMcName(typed);

  async function search() {
    if (!valid) return;
    const r = await run(() => lookupPlayer(serverId, typed), { refresh: false, silent: true });
    if (r.ok && r.data) setProfile(r.data);
    else setProfile(null);
  }

  return (
    <PanelCard className="space-y-4">
      <h3 className="font-semibold text-text-primary">{t("panel.tools.lk.title")}</h3>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void search(); }}>
        <input dir="ltr" className="input min-w-0 flex-1 text-start font-mono" value={name} onChange={(e) => setName(e.target.value)} placeholder={t("panel.tools.lk.ph")} maxLength={16} autoComplete="off" autoCapitalize="off" spellCheck={false} aria-label={t("panel.tools.lk.aria")} data-testid="lookup-name" />
        <button className="btn-primary shrink-0" disabled={!valid || pending} data-testid="lookup-go">
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />} {t("panel.tools.lk.go")}
        </button>
      </form>
      {typed !== "" && !valid && <p className="text-xs text-status-pending">{t("panel.tools.lk.invalid")}</p>}
      {profile && (
        <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-start" data-testid="lookup-result">
          <div className="flex items-center gap-3">
            <Head uuid={profile.uuid} name={profile.name} />
            <div className="min-w-0 sm:hidden"><div className="truncate text-base font-semibold text-text-primary">{profile.name}</div></div>
          </div>
          <dl className="min-w-0 flex-1 space-y-3 text-sm">
            <div className="hidden sm:block"><dt className="label">{t("panel.tools.lk.name")}</dt><dd dir="ltr" className="truncate text-start font-semibold text-text-primary">{profile.name}</dd></div>
            <div><dt className="label">UUID</dt><dd><CopyButton className="font-mono" value={profile.uuidDashed} /></dd></div>
            <div><dt className="label">{t("panel.tools.lk.uuidNoDash")}</dt><dd><CopyButton className="font-mono" value={profile.uuid} /></dd></div>
            <div>
              <dt className="label">{t("panel.tools.lk.offline")}</dt>
              <dd><CopyButton className="font-mono" value={profile.offlineUuid} /></dd>
              <dd className="mt-1 text-xs text-text-secondary">{t("panel.tools.lk.offlineNote")}</dd>
            </div>
          </dl>
        </div>
      )}
    </PanelCard>
  );
}
