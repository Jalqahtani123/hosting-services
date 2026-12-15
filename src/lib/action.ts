import { scrubInternalMessage } from "./customer-safe";

export type ActionResult<T = undefined> = { ok: true; data?: T; message?: string } | { ok: false; error: string };

export function ok<T>(data?: T, message?: string): ActionResult<T> {
  return { ok: true, data, message };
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
    if (err instanceof Error && err.name === "CraftyError") return fail(scrubInternalMessage(err.message));
    return fail(err instanceof Error ? err.message : "Something went wrong");
  }
}
