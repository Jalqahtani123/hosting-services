import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Customers and staff must never see internal addresses (see driftpvp-rules: "Customers never see
 * ... internal URLs"). Staff with only a page permission (e.g. canViewCraftyMonitor) are not allowed
 * to see IPs unmasked, so UI source must use neutral placeholders such as https://<crafty-host>:8443.
 *
 * Scans src/components and src/app for private-range IPv4 literals. Server-only code in src/lib
 * (comments, env docs) is out of scope.
 */
const ROOT = join(__dirname, "..");
const DIRS = ["src/components", "src/app"];

// Files allowed to contain private IPs (admin-only pages guarded by requireAdmin), as repo-relative paths.
// Keep empty unless a page is strictly admin-only; add a justification comment per entry.
const EXEMPT: string[] = [];

const PRIVATE_IP = /\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b/;

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(tsx?|jsx?)$/.test(name) && !/\.test\./.test(name)) out.push(p);
  }
  return out;
}

describe("no private IP literals in UI source", () => {
  it("has none outside the documented exemption list", () => {
    const hits: string[] = [];
    for (const d of DIRS) {
      for (const f of walk(join(ROOT, d))) {
        const rel = relative(ROOT, f).split("\\").join("/");
        if (EXEMPT.includes(rel)) continue;
        readFileSync(f, "utf8").split("\n").forEach((line, i) => {
          if (PRIVATE_IP.test(line)) hits.push(`${rel}:${i + 1}`);
        });
      }
    }
    expect(hits).toEqual([]);
  });

  it("detector matches private ranges only", () => {
    for (const ip of ["192.168.1.50", "10.0.0.1", "172.16.0.1", "172.31.9.9"]) expect(PRIVATE_IP.test(ip)).toBe(true);
    for (const ip of ["172.32.0.1", "8.8.8.8", "1.2.3.4"]) expect(PRIVATE_IP.test(ip)).toBe(false);
  });
});
