import type { ReactNode } from "react";
import { getSettings } from "@/lib/settings";
import { Brand } from "@/components/brand";

export default async function AuthLayout({ children }: { children: ReactNode }) {
  const s = await getSettings();
  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-12">
      <div className="pointer-events-none absolute -top-40 left-1/2 h-96 w-[40rem] -translate-x-1/2 rounded-full bg-brand/15 blur-3xl" />
      <div className="relative w-full max-w-md">
        <div className="mb-6 flex justify-center">
          <Brand name={s.brandName} logoUrl={s.logoUrl} />
        </div>
        <div className="card p-7">{children}</div>
      </div>
    </div>
  );
}
