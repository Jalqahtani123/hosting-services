"use client";

import { Printer } from "lucide-react";
import { useT } from "@/components/i18n-provider";

export function PrintButton() {
  const { t } = useT();
  return (
    <button onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-lg bg-bg-inset px-4 py-2 text-sm font-semibold text-text-primary hover:bg-bg-elevated">
      <Printer className="h-4 w-4" /> {t("dash.receipt.print")}
    </button>
  );
}
