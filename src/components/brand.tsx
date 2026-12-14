import Link from "next/link";
import { Pickaxe } from "lucide-react";

export function Brand({ name, logoUrl, href = "/" }: { name: string; logoUrl: string | null; href?: string }) {
  return (
    <Link href={href} className="flex items-center gap-2.5 font-extrabold tracking-tight text-white">
      {logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logoUrl} alt="" className="h-8 w-8 rounded-lg object-cover" />
      ) : (
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-brand to-accent">
          <Pickaxe className="h-4.5 w-4.5 text-zinc-950" />
        </span>
      )}
      <span>{name}</span>
    </Link>
  );
}
