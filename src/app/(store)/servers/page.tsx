import type { Metadata } from "next";
import { Users } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { getLocale, t } from "@/lib/i18n";
import { SOFTWARE_INFO } from "@/lib/minecraft";
import { CopyButton } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { pageMetadata, siteDescription } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  const s = await getSettings();
  return pageMetadata({ title: "Server directory", description: siteDescription(s.brandName), siteName: s.brandName });
}
export const dynamic = "force-dynamic";

export default async function ServersDirectoryPage() {
  const [lang, settings] = await Promise.all([getLocale(), getSettings()]);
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
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
      <h1 className="display text-2xl sm:text-3xl">{t(lang, "dir.title")}</h1>
      <p className="mt-2 text-text-secondary">{t(lang, "dir.subtitle")}</p>
      {rows.length === 0 ? (
        <p className="mt-10 card p-8 text-center text-text-secondary" data-testid="directory-empty">{t(lang, "dir.empty")}</p>
      ) : (
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-testid="directory-list">
          {rows.map((r) => (
            <div key={r.id} className="card flex flex-col gap-3 overflow-hidden p-5">
              {r.banner && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={r.banner} alt="" data-testid="directory-banner" loading="lazy" referrerPolicy="no-referrer" className="-mx-5 -mt-5 h-28 w-[calc(100%+2.5rem)] max-w-none object-cover" />
              )}
              <div className="flex items-start justify-between gap-2">
                <h2 className="min-w-0 truncate text-lg font-semibold text-text-primary">{r.flag} {r.name}</h2>
                <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums", r.online ? "bg-status-online/10 text-status-online" : "bg-status-pending/[0.08] text-text-secondary")}>
                  <Users className="h-3.5 w-3.5" /> {r.online ? t(lang, "dir.online", { n: r.max ? `${r.players}/${r.max}` : r.players }) : t(lang, "dir.offline")}
                </span>
              </div>
              {r.blurb && <p className="text-sm text-text-secondary">{r.blurb}</p>}
              <div className="mt-auto flex flex-wrap items-center gap-2 text-xs">
                <span className="badge border border-status-pending/20 bg-status-pending/10 text-status-pending">{r.software} {r.version}</span>
              </div>
              {r.address && (
                <div className="flex items-center justify-between gap-2 card-2 px-3 py-2" dir="ltr">
                  <code className="num truncate text-sm text-text-primary">{r.address}</code>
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
