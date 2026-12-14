"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { TopUpModal } from "./topup-modal";

export function WalletTopUpButton(props: { instructions: string; currency: string; minTopUp: number }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn-primary" onClick={() => setOpen(true)}>
        <Plus className="h-4 w-4" /> Add Funds / Top Up
      </button>
      <TopUpModal open={open} onClose={() => setOpen(false)} {...props} />
    </>
  );
}
