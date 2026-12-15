import type { Metadata } from "next";
import { Users } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { getLocale, t } from "@/lib/i18n";
import { SOFTWARE_INFO } from "@/lib/minecraft";
import { CopyButton } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { getNetworkModes } from "@/lib/store-data";
import { defaultSectionProps } from "@/lib/sections";
import { DEFAULT_SECTION_AR } from "@/lib/i18n-dict";
import { NetworkShowcaseSection } from "@/components/storefront/network-showcase";

export const metadata: Metadata = { title: "Server directory" };
export const dynamic = "force-dynamic";

export default async function ServersDirectoryPage() {
  const [lang, settings, network] = await Promise.all([getLocale(), getSettings(), getNetworkModes()]);
  const netCopy = lang === "ar" ? (DEFAULT_SECTION_AR.NetworkShowcase as { title: string; subtitle: string }) : defaultSectionProps("NetworkShowcase");
  const servers = await prisma.server.findMany({
    where: { listed: true, billingState: "ACTIVE", status: { notIn: ["TERMINATED", "SUSPENDED", "ARCHIVED"] }, staffOnly: false },
    orderBy: [{ lastPlayers: "desc" }, { createdAt: "asc" }],
    take: 100,
    include: { node: { select: { publicIp: true, flag: true } } },
  });
  const rows = servers.map((s) => {
    const ip = s.numericIp ?? s.node?.publicIp ?? process.env.PUBLIC_IP ?? null;
    const address = s.subdomain ? `${s.subdomain}.${settings.domainSuffix}` : ip ? (s.port && s.port !== 25565 ? `${ip}:${s.port}` : ip) : null;
    const online = s.status === "RUNNING";
    return { id: s.id, name: s.name, blurb: s.listingBlurb, banner: s.listingBannerUrl, address, online, players: s.lastPlayers ?? 0, max: s.lastMaxPlayers, software: SOFTWARE_INFO[s.software as keyof typeof SOFTWARE_INFO]?.label ?? s.software, version: s.version, flag: s.node?.flag ?? "🇶🇦" };
  });
  return (
    <>
    <NetworkShowcaseSection heading modes={network} lang={lang} title={netCopy.title} subtitle={netCopy.subtitle} />
    <div className="mx-auto max-w-6xl px-4 pb-12 sm:px-6">
      <h2 className="text-2xl font-black text-white sm:text-3xl">{t(lang, "dir.title")}</h2>
      <p className="mt-2 text-zinc-400">{t(lang, "dir.subtitle")}</p>
      {rows.length === 0 ? (
        <p className="mt-10 rounded-2xl border border-white/10 bg-white/5 p-8 text-center text-zinc-400" data-testid="directory-empty">{t(lang, "dir.empty")}</p>
      ) : (
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-testid="directory-list">
          {rows.map((r) => (
            <div key={r.id} className="card flex flex-col gap-3 overflow-hidden p-5">
              {r.banner && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={r.banner} alt="" data-testid="directory-banner" loading="lazy" referrerPolicy="no-referrer" className="-mx-5 -mt-5 h-28 w-[calc(100%+2.5rem)] max-w-none object-cover" />
              )}
              <div className="flex items-start justify-between gap-2">
                <h2 className="min-w-0 truncate text-lg font-bold text-white">{r.flag} {r.name}</h2>
                <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums", r.online ? "bg-emerald-500/15 text-emerald-300" : "bg-white/5 text-zinc-400")}>
                  <Users className="h-3.5 w-3.5" /> {r.online ? t(lang, "dir.online", { n: r.max ? `${r.players}/${r.max}` : r.players }) : t(lang, "dir.offline")}
                </span>
              </div>
              {r.blurb && <p className="text-sm text-zinc-300">{r.blurb}</p>}
              <div className="mt-auto flex flex-wrap items-center gap-2 text-xs">
                <span className="badge bg-white/10 text-zinc-200">{r.software} {r.version}</span>
              </div>
              {r.address && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-zinc-950/60 px-3 py-2" dir="ltr">
                  <code className="truncate font-mono text-sm text-white">{r.address}</code>
                  <CopyButton value={r.address} />
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
    </>
  );
}
