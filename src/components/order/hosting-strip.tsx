import { Archive, HardDrive, MapPin } from "lucide-react";
import { PingChip } from "@/components/storefront/ping-chip";
import { LtrText } from "@/components/storefront/ltr-text";
import { translate, type Lang } from "@/lib/i18n-dict";

/** One calm line of facts under the capacity badge on /configure. Static items render first; the client-measured ping chip hides itself when it fails. */
export function HostingStrip({ region, backups, lang }: { region?: string | null; backups: boolean; lang: Lang }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-text-secondary sm:text-sm" data-testid="hosting-strip">
      {region && (
        <li className="inline-flex items-center gap-1.5">
          <MapPin className="h-3.5 w-3.5 shrink-0 text-accent-primary" aria-hidden />
          <span><LtrText lang={lang} k="trust.hostedIn" vars={{ region }} /></span>
        </li>
      )}
      <li className="inline-flex items-center gap-1.5">
        <HardDrive className="h-3.5 w-3.5 shrink-0 text-accent-primary" aria-hidden />
        <span>{translate(lang, "cfg.nvme")}</span>
      </li>
      {backups && (
        <li className="inline-flex items-center gap-1.5">
          <Archive className="h-3.5 w-3.5 shrink-0 text-accent-primary" aria-hidden />
          <span>{translate(lang, "cfg.backups")}</span>
        </li>
      )}
      <li className="min-w-0 empty:hidden"><PingChip lang={lang} /></li>
    </ul>
  );
}
