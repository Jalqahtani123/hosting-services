import { isInternalMessage, scrubInternalMessage } from "./customer-safe";

export type ToastLink = { href: string; label: string };

export type ActionResult<T = undefined> = { ok: true; data?: T; message?: string; link?: ToastLink } | { ok: false; error: string };

export function ok<T>(data?: T, message?: string): ActionResult<T> {
  return { ok: true, data, message };
}

/** Success with a toast action link, e.g. “Top-up approved (+50 QAR) — View receipt”. */
export function okLink<T>(data: T | undefined, message: string, link: ToastLink): ActionResult<T> {
  return { ok: true, data, message, link };
}

export function fail(error: string): { ok: false; error: string } {
  return { ok: false, error };
}

/** Wraps a server action body so thrown errors become a friendly result (redirects still propagate). */
export async function safe<T>(fn: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await fn();
  } catch (err) {
    if (err && typeof err === "object" && "digest" in err && String((err as { digest: unknown }).digest).startsWith("NEXT_")) throw err;
    console.error("[action]", err);
    // Backend errors (Crafty or any provisioner message naming it) are scrubbed so customers never see hosts, env names or the product name.
    if (err instanceof Error && (err.name === "CraftyError" || isInternalMessage(err.message))) return fail(scrubInternalMessage(err.message));
    return fail(err instanceof Error ? err.message : "Something went wrong");
  }
}
