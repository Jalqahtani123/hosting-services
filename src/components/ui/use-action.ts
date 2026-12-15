"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "./toast";
import type { ActionResult } from "@/lib/action";

/** Runs a server action, shows a toast for the result and refreshes server components. */
export function useAction() {
  const toast = useToast();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const run = useCallback(
    async <T,>(fn: () => Promise<ActionResult<T>>, opts: { refresh?: boolean; silent?: boolean; success?: string } = {}) => {
      setPending(true);
      try {
        const res = await fn();
        if (res.ok) {
          if (!opts.silent && (opts.success || res.message)) toast("success", opts.success ?? res.message!, res.link);
          if (opts.refresh !== false) router.refresh();
        } else toast("error", res.error);
        return res;
      } catch (err) {
        toast("error", err instanceof Error ? err.message : "Request failed");
        return { ok: false, error: "Request failed" } as ActionResult<T>;
      } finally {
        setPending(false);
      }
    },
    [router, toast],
  );
  return { run, pending };
}
