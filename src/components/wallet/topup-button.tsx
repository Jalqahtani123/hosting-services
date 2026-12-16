"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { TopUpModal, type TopUpConfig } from "./topup-modal";

export function WalletTopUpButton({ config, initialAmount }: { config: TopUpConfig; initialAmount?: number }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn-primary min-h-11 w-full sm:w-auto" onClick={() => setOpen(true)}>
        <Plus className="h-4 w-4" /> Add Funds / Top Up
      </button>
      <TopUpModal open={open} onClose={() => setOpen(false)} config={config} initialAmount={initialAmount} />
    </>
  );
}
