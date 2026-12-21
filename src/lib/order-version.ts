import type { Software } from "@prisma/client";
import { checkJava } from "./java";
import { SOFTWARE_CARDS, versionsForKey } from "./plan-software";
import type { SoftwareKey } from "./plan-config";

/**
 * Server-side version + Java validation for a new order. Pure (the catalog lookup is injected) so it can be unit tested.
 * Returns a customer-facing message, or null when the combination is fine.
 *  - the curated list stays valid (backwards compatible), anything else must be in the live / cached catalog
 *  - when the catalog is completely unavailable `isAllowed` falls back to the permissive built-in list
 *  - an explicit Java runtime (from a preset) that cannot run the version / proxy is refused before anything is created
 */
export async function orderVersionProblem(
  key: SoftwareKey,
  version: string,
  isAllowed: (software: Software, version: string) => Promise<boolean>,
  presetJava?: number | null,
): Promise<string | null> {
  const card = SOFTWARE_CARDS[key];
  if (!/^[\w.+ -]{1,40}$/.test(version)) return "Unsupported version for this software";
  if (card.bedrockEnabled && /^1\.8(\.|$)/.test(version)) return "Unsupported version for this software";
  if (!versionsForKey(key).includes(version) && !(await isAllowed(card.software, version))) return "Unsupported version for this software";
  if (presetJava) {
    const c = checkJava(presetJava, version, card.software);
    if (c.level === "block") return c.message;
  }
  return null;
}
