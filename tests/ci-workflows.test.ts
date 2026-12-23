import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const dir = join(process.cwd(), ".github", "workflows");
const read = (f: string) => readFileSync(join(dir, f), "utf8").replace(/\r/g, "");
const pr = read("pr-checks.yml");
const docker = read("docker.yml");

// Drop comment lines so header prose cannot satisfy or break assertions.
const code = (s: string) =>
  s
    .split("\n")
    .filter((l) => !l.trim().startsWith("#"))
    .join("\n");

// Returns the indented block under a top-level key (e.g. "on:"); also accepts a quoted key ("on":).
function topBlock(src: string, key: string): string {
  const lines = code(src).split("\n");
  const start = lines.findIndex((l) => l === `${key}:` || l === `"${key}":` || l === `'${key}':`);
  if (start < 0) return "";
  const out: string[] = [];
  for (const l of lines.slice(start + 1)) {
    if (l.trim() !== "" && !/^\s/.test(l)) break;
    out.push(l);
  }
  return out.join("\n");
}

const keys = (block: string) => block.match(/^ {2}[\w-]+:/gm)?.map((s) => s.trim());

const usesOf = (src: string) => [...code(src).matchAll(/uses:\s*(\S+)/g)].map((m) => m[1]);
const pinned = (src: string, action: string) => usesOf(src).filter((u) => u.startsWith(`${action}@`));

describe("pr-checks.yml", () => {
  const c = code(pr);
  const on = topBlock(pr, "on");
  const job = topBlock(pr, "jobs");

  it("triggers only on pull_request to main and workflow_dispatch", () => {
    expect(keys(on)).toEqual(["pull_request:", "workflow_dispatch:"]);
    expect(on).toMatch(/branches: \[main\]/);
    expect(on).toMatch(/ready_for_review/);
    for (const bad of ["pull_request_target", "workflow_run", "schedule", "issue_comment", "pull_request_review"]) {
      expect(c).not.toContain(bad);
    }
  });

  it("has read-only permissions: only contents: read, no write anywhere", () => {
    const perms = topBlock(pr, "permissions")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    expect(perms).toEqual(["contents: read"]);
    expect(c).not.toMatch(/:\s*write\b/);
    expect(c).not.toMatch(/self-hosted/);
  });

  it("references no secrets, token, docker or registry", () => {
    expect(c).not.toMatch(/secrets\b|github\.token|GITHUB_TOKEN/i);
    expect(c).not.toMatch(/docker/i);
    expect(c.toLowerCase()).not.toContain("ghcr");
  });

  it("runs install, typecheck and unit tests as steps", () => {
    expect(c).toMatch(/^\s*run: npm ci$/m);
    expect(c).toMatch(/^\s*run: npx tsc --noEmit$/m);
    expect(c).toMatch(/^\s*run: npm test$/m);
  });

  it("only uses checkout and setup-node, pinned like docker.yml", () => {
    const all = usesOf(pr);
    expect(all.length).toBeGreaterThan(0);
    for (const u of all) {
      expect(u.startsWith("actions/checkout@") || u.startsWith("actions/setup-node@")).toBe(true);
    }
    for (const action of ["actions/checkout", "actions/setup-node"]) {
      const a = pinned(pr, action);
      expect(a.length).toBeGreaterThan(0);
      expect(new Set(a)).toEqual(new Set([pinned(docker, action)[0]]));
    }
  });

  it("has concurrency, a job timeout and the draft guard", () => {
    const conc = topBlock(pr, "concurrency");
    expect(conc).toMatch(/group: pr-checks-/);
    expect(conc).toMatch(/cancel-in-progress: true/);
    expect(job).toMatch(/^ {4}timeout-minutes: 15$/m);
    expect(job).toMatch(/^ {4}if: github\.event\.pull_request\.draft == false/m);
    expect(job).toContain("github.event_name == 'workflow_dispatch'");
  });
});

describe("docker.yml", () => {
  it("still runs only on push to main and workflow_dispatch", () => {
    const on = topBlock(docker, "on");
    expect(on).toMatch(/branches: \[main\]/);
    expect(keys(on)).toEqual(["push:", "workflow_dispatch:"]);
    expect(code(docker)).not.toContain("pull_request");
  });
});
