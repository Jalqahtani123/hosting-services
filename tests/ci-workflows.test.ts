import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const dir = join(process.cwd(), ".github", "workflows");
const pr = readFileSync(join(dir, "pr-checks.yml"), "utf8");
const docker = readFileSync(join(dir, "docker.yml"), "utf8");

// Drop comment lines so header prose cannot satisfy or break assertions.
const code = (s: string) =>
  s
    .split("\n")
    .filter((l) => !l.trim().startsWith("#"))
    .join("\n");

// Returns the indented block under a top-level key (e.g. "on:").
function topBlock(src: string, key: string): string {
  const lines = code(src).split("\n");
  const start = lines.findIndex((l) => l === `${key}:`);
  if (start < 0) return "";
  const out: string[] = [];
  for (const l of lines.slice(start + 1)) {
    if (l.trim() !== "" && !/^\s/.test(l)) break;
    out.push(l);
  }
  return out.join("\n");
}

const uses = (src: string, action: string) =>
  [...code(src).matchAll(new RegExp(`uses:\\s*(${action}@\\S+)`, "g"))].map((m) => m[1]);

describe("pr-checks.yml", () => {
  const on = topBlock(pr, "on");

  it("triggers on pull_request to main and workflow_dispatch, never pull_request_target", () => {
    expect(on).toMatch(/^ {2}pull_request:/m);
    expect(on).toMatch(/branches: \[main\]/);
    expect(on).toMatch(/ready_for_review/);
    expect(on).toMatch(/^ {2}workflow_dispatch:/m);
    expect(code(pr)).not.toContain("pull_request_target");
    expect(on).not.toMatch(/^ {2}push:/m);
  });

  it("has read-only permissions: only contents: read", () => {
    const perms = topBlock(pr, "permissions")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    expect(perms).toEqual(["contents: read"]);
  });

  it("references no secrets, docker or registry", () => {
    const c = code(pr);
    expect(c).not.toContain("secrets.");
    expect(c).not.toMatch(/docker\//);
    expect(c.toLowerCase()).not.toContain("ghcr");
    expect(c).not.toMatch(/packages:\s*write/);
  });

  it("runs typecheck and unit tests", () => {
    expect(pr).toContain("npx tsc --noEmit");
    expect(pr).toContain("npm test");
    expect(pr).toContain("npm ci");
  });

  it("pins the same checkout and setup-node versions as docker.yml", () => {
    for (const action of ["actions/checkout", "actions/setup-node"]) {
      const a = uses(pr, action);
      expect(a.length).toBeGreaterThan(0);
      expect(new Set(a).size).toBe(1);
      expect(a[0]).toBe(uses(docker, action)[0]);
    }
    expect(code(pr).match(/uses:/g)?.length).toBe(2);
  });

  it("has concurrency and a job timeout", () => {
    expect(topBlock(pr, "concurrency")).toMatch(/cancel-in-progress: true/);
    expect(pr).toMatch(/group: pr-checks-/);
    expect(pr).toMatch(/timeout-minutes: 15/);
    expect(pr).toMatch(/draft == false/);
  });
});

describe("docker.yml", () => {
  it("still runs only on push to main and workflow_dispatch", () => {
    const on = topBlock(docker, "on");
    expect(on).toMatch(/^ {2}push:/m);
    expect(on).toMatch(/branches: \[main\]/);
    expect(on).toMatch(/^ {2}workflow_dispatch:/m);
    expect(on).not.toMatch(/pull_request/);
    expect(code(docker)).not.toContain("pull_request");
    const triggers = on.match(/^ {2}\w+:/gm)?.map((s) => s.trim());
    expect(triggers).toEqual(["push:", "workflow_dispatch:"]);
  });
});
