import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { serverHasZipFolder } from "@/lib/server-zip";
import { afterEach, describe, expect, it, vi } from "vitest";
import sitemap from "@/app/sitemap";
import { SITEMAP_PATHS, pageMetadata, siteDescription } from "@/lib/seo";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("layout metadata", () => {
  const layout = read("src/app/layout.tsx");
  it("declares openGraph and twitter from the page title/description", () => {
    expect(layout).toMatch(/openGraph: \{ title, description, siteName: s\.brandName, type: "website" \}/);
    expect(layout).toMatch(/twitter: \{ card: "summary", title, description \}/);
    expect(layout).not.toMatch(/images:/);
  });
  it("has no hard-coded domains or localhost", () => {
    expect(layout).not.toMatch(/localhost|https?:\/\/[a-z0-9.-]+\.[a-z]{2,}/i);
  });
  it("guards metadataBase with try/catch and only when an origin is configured", () => {
    expect(layout).toMatch(/try \{[\s\S]*configuredOrigin\(\)[\s\S]*new URL\(origin\)[\s\S]*\} catch/);
    expect(layout).toMatch(/metadataBase \? \{ metadataBase, alternates: \{ canonical: "\.\/" \} \} : \{\}/);
  });
  it("points the apple icon at the shipped apple-touch-icon", () => {
    expect(layout).toContain('apple: [{ url: "/apple-touch-icon.png", sizes: "180x180" }]');
  });
});

describe("sitemap", () => {
  it("lists only public storefront routes", () => {
    expect([...SITEMAP_PATHS]).toEqual(["/", "/plans", "/configure", "/servers", "/status", "/terms", "/privacy", "/refunds"]);
    for (const p of SITEMAP_PATHS) expect(p).not.toMatch(/demo|login|register|dashboard|admin|api/);
  });
  afterEach(() => vi.unstubAllEnvs());
  it("emits absolute URLs on the configured origin", () => {
    for (const k of ["AUTH_PUBLIC_URL", "NEXTAUTH_URL", "APP_URL"]) vi.stubEnv(k, "");
    vi.stubEnv("AUTH_URL", "https://example.test/some/path");
    const urls = sitemap().map((e) => e.url);
    expect(urls).toHaveLength(8);
    expect(urls).toContain("https://example.test");
    expect(urls).toContain("https://example.test/plans");
    expect(urls.join(" ")).not.toMatch(/demo|dashboard|admin|login|localhost/);
  });
  it("is empty without any configured origin", () => {
    for (const k of ["AUTH_PUBLIC_URL", "AUTH_URL", "NEXTAUTH_URL", "APP_URL"]) vi.stubEnv(k, "");
    expect(sitemap()).toEqual([]);
  });
  it("robots.txt stays static and does not name a domain", () => {
    expect(read("public/robots.txt")).not.toMatch(/Sitemap:|https?:\/\//i);
  });
});

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    const f = join(dir, e);
    if (statSync(f).isDirectory()) walk(f, out);
    else if (/\.tsx$/.test(f)) out.push(f);
  }
  return out;
}

describe("target=_blank", () => {
  // Money / wallet / receipt files that are deliberately left untouched would be listed here.
  const ALLOW: string[] = [];
  it("always carries rel with noopener (noreferrer implies it)", () => {
    const bad: string[] = [];
    for (const f of walk(join(process.cwd(), "src"))) {
      if (ALLOW.some((a) => f.endsWith(a))) continue;
      const src = readFileSync(f, "utf8");
      for (const m of src.matchAll(/<(?:a|Link)\b(?:[^>]|=>)*?target="_blank"(?:[^>]|=>)*>/g)) {
        if (!/rel="[^"]*(noopener|noreferrer)[^"]*"/.test(m[0])) bad.push(`${f}: ${m[0].slice(0, 80)}`);
      }
    }
    expect(bad).toEqual([]);
  });
});

describe("serverHasZipFolder", () => {
  let tmp = "";
  afterEach(() => {
    vi.unstubAllEnvs();
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
    tmp = "";
  });
  const setup = () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "zip-"));
    const root = path.join(tmp, "servers");
    fs.mkdirSync(root);
    vi.stubEnv("SERVERS_DATA_DIR", root);
    return root;
  };
  it("is true for a slug server whose customer_<slug> folder exists, false when missing", async () => {
    const root = setup();
    fs.mkdirSync(path.join(root, "customer_alpha"));
    expect(await serverHasZipFolder({ id: "s1", slug: "alpha" })).toBe(true);
    expect(await serverHasZipFolder({ id: "s2", slug: "beta" })).toBe(false);
  });
  it("is true for a legacy server (no slug) whose <id> folder exists", async () => {
    const root = setup();
    fs.mkdirSync(path.join(root, "legacy1"));
    expect(await serverHasZipFolder({ id: "legacy1", slug: null })).toBe(true);
    expect(await serverHasZipFolder({ id: "legacy2", slug: null })).toBe(false);
  });
  it("is false for a symlink pointing outside the root", async () => {
    const root = setup();
    const outside = path.join(tmp, "outside");
    fs.mkdirSync(outside);
    fs.symlinkSync(outside, path.join(root, "customer_evil"));
    expect(await serverHasZipFolder({ id: "s3", slug: "evil" })).toBe(false);
  });
  it("is false instead of throwing on an unsafe folder name", async () => {
    setup();
    expect(await serverHasZipFolder({ id: "../x", slug: null })).toBe(false);
  });
});

describe("server ZIP download", () => {
  it("route keeps serving any server whose folder exists (no provisioner gate)", () => {
    const route = read("src/app/api/admin/servers/[id]/download/route.ts");
    expect(route).not.toMatch(/provisioner/);
    expect(route).toContain("realServerFolder(serversRoot(), serverFolderName(server))");
    expect(route).toContain("realArchivedFolder(serversRoot(), server.archivedPath)");
    expect(route).toContain("This server has no folder on this host");
  });
  it("the board link is decided by real folder presence computed server-side", () => {
    expect(read("src/app/admin/servers/page.tsx")).toContain("serverHasZipFolder(x)");
    expect(read("src/lib/server-zip.ts")).toContain("realServerFolder(serversRoot(), serverFolderName(server))");
    expect(read("src/components/admin/server-board.tsx")).toContain("{s.hasFolder && <a");
  });
});

describe("pageMetadata", () => {
  it("passes title and description through to og and twitter without undefined keys", () => {
    const m = pageMetadata({ title: "Plans", description: "D", siteName: "Brand" });
    expect(m).toEqual({
      title: "Plans",
      description: "D",
      openGraph: { title: "Plans", description: "D", siteName: "Brand", type: "website" },
      twitter: { card: "summary", title: "Plans", description: "D" },
    });
    const bare = pageMetadata({ title: "T" });
    expect(JSON.stringify(bare)).not.toContain("undefined");
    expect(Object.keys(bare.openGraph ?? {})).toEqual(["title", "type"]);
  });
  it("siteDescription matches the root layout description", () => {
    expect(siteDescription("B")).toBe("Lag-free Minecraft server hosting by B. Instant setup, wallet billing, full control panel.");
    expect(read("src/app/layout.tsx")).toContain("siteDescription(s.brandName)");
  });
  it("is used by the public storefront pages and not by status/demo", () => {
    for (const p of ["plans", "configure", "servers", "terms", "privacy", "refunds"]) {
      expect(read(`src/app/(store)/${p}/page.tsx`)).toContain("pageMetadata(");
    }
    expect(read("src/app/(store)/status/page.tsx")).not.toContain("pageMetadata");
  });
});

describe("route bar css", () => {
  const css = read("src/app/globals.css");
  it("animates only while active", () => {
    expect(css).toMatch(/\.route-bar > i \{[^}]*\}/);
    expect(css.match(/\.route-bar > i \{[^}]*\}/)![0]).not.toContain("animation");
    expect(css).toContain('.route-bar[data-active="true"] > i { animation: route-bar 1100ms ease-in-out infinite; }');
    expect(css).toMatch(/prefers-reduced-motion[\s\S]*\.route-bar > i, \.route-bar\[data-active="true"\] > i \{ animation: none/);
  });
});
