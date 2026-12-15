"use client";

import { Printer } from "lucide-react";

export function PrintButton() {
  return (
    <button type="button" className="btn-primary btn-sm" data-testid="print-report" onClick={() => window.print()}>
      <Printer className="h-3.5 w-3.5" /> Print report
    </button>
  );
}
