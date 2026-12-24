import Link from "next/link";
import { BrandMark } from "./brand-mark";

/** "DriftPVP Hosting" becomes Drift (white) + PVP (cyan) over a small HOSTING line; any other name is shown as typed. */
function Wordmark({ name }: { name: string }) {
  const m = name.trim().match(/^drift\s*pvp\b\s*(.*)$/i);
  if (!m) return <span className="truncate">{name}</span>;
  return (
    <span className="flex min-w-0 flex-col leading-none">
      <span className="text-base font-semibold tracking-tight sm:text-[17px]">
        <span className="text-text-primary">Drift</span>
        <span className="text-text-secondary">PVP</span>
      </span>
      {m[1] && <span className="mt-1 hidden truncate text-[10px] min-[400px]:block font-semibold uppercase tracking-[0.28em] text-text-secondary">{m[1]}</span>}
    </span>
  );
}

export function Brand({ name, logoUrl, href = "/" }: { name: string; logoUrl: string | null; href?: string }) {
  return (
    <Link href={href} className="flex min-w-0 items-center gap-2 font-extrabold tracking-tight text-text-primary coarse:min-h-11" aria-label={name}>
      {logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logoUrl} alt="" className="h-8 w-8 shrink-0 rounded-lg object-cover" />
      ) : (
        <BrandMark className="h-8 sm:h-9" />
      )}
      <Wordmark name={name} />
    </Link>
  );
}
