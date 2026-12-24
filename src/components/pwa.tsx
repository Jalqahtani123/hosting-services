"use client";

import { useEffect } from "react";
import { markHydrated } from "@/components/ui/count-up";

/** Registers the service worker (production only) and stores ?ref=CODE referral links for 30 days. */
export function ClientBoot() {
  useEffect(() => {
    markHydrated();
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
    const ref = new URLSearchParams(window.location.search).get("ref");
    if (ref && /^[A-Za-z0-9_-]{3,24}$/.test(ref)) {
      document.cookie = `ref=${encodeURIComponent(ref.toUpperCase())}; max-age=${60 * 60 * 24 * 30}; path=/; samesite=lax`;
    }
  }, []);
  return null;
}
