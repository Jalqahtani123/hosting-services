import { formatMoney } from "@/lib/money";
import type { StorePackage } from "@/lib/packages";

/** Side-by-side spec table for the preset plans. Scrolls sideways on narrow screens. */
export function PlanComparison({ packages, currency }: { packages: StorePackage[]; currency: string }) {
  const rows: { label: string; value: (p: StorePackage) => string }[] = [
    { label: "Price per month", value: (p) => formatMoney(p.priceMinor, currency) },
    { label: "RAM", value: (p) => `${p.ramGb} GB` },
    { label: "vCPU", value: (p) => String(p.vcpu) },
    { label: "Players", value: (p) => String(p.maxPlayers) },
    { label: "NVMe storage", value: (p) => `${p.storageGb} GB` },
  ];
  return (
    <div className="card overflow-x-auto scrollbar-thin" data-testid="plan-comparison">
      <table className="w-full min-w-[32rem] text-sm">
        <thead>
          <tr className="border-b border-white/10 text-start text-zinc-400">
            <th className="sticky start-0 bg-zinc-900 px-4 py-3 text-start font-medium" scope="col"><span className="sr-only">Spec</span></th>
            {packages.map((p) => <th key={p.id} scope="col" className="whitespace-nowrap px-4 py-3 text-start font-bold text-white">{p.name}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-white/5">
          {rows.map((r) => (
            <tr key={r.label}>
              <th scope="row" className="sticky start-0 whitespace-nowrap bg-zinc-900 px-4 py-3 text-start font-medium text-zinc-400">{r.label}</th>
              {packages.map((p) => <td key={p.id} className="whitespace-nowrap px-4 py-3 tabular-nums text-zinc-200" dir="ltr">{r.value(p)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
