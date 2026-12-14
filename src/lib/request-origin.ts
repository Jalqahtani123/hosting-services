import "server-only";
import { headers } from "next/headers";
import { configuredOrigin, getRequestOrigin } from "./origin";

/** getRequestOrigin() for server components, server actions and route handlers. */
export async function requestOrigin(): Promise<string> {
  try {
    return getRequestOrigin(await headers());
  } catch {
    // no request in scope (scheduler, startup)
    return configuredOrigin() ?? "";
  }
}

/**
 * Base for links that leave the browser (emails, Discord notices, password-reset links).
 * Prefers the configured public URL so an attacker can't poison a reset link via a forged
 * Host header; without one, uses the requesting host.
 */
export async function linkBase(): Promise<string> {
  return configuredOrigin() ?? (await requestOrigin());
}
