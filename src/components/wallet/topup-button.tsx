"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { TopUpModal, type TopUpConfig } from "./topup-modal";
import { useT } from "@/components/i18n-provider";

export function WalletTopUpButton({ config, initialAmount }: { config: TopUpConfig; initialAmount?: number }) {
  const { t, lang } = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn-primary min-h-11 w-full sm:w-auto" onClick={() => setOpen(true)}>
        <Plus className="h-4 w-4" /> {t("wallet.addFunds")}
      </button>
      <TopUpModal open={open} onClose={() => setOpen(false)} config={config} initialAmount={initialAmount} lang={lang} />
    </>
  );
}
