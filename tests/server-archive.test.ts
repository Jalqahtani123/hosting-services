import { TRIAL_EXPIRED_REASON } from "@/lib/trial";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  archiveDateStamp, archiveDestination, archivedChild, archivedDirName, archivedNamesForSlug, assertInside, isInside, isSafeSegment,
  listArchivedDirs, moveFolderToArchive, planRestoreBilling, purgeArchivedFolder, realServerFolder, restoreFolderFromArchive, restoreTarget,
} from "@/lib/server-archive";

describe("archive path builders (pure)", () => {
  const day = new Date("2026-12-20T10:00:00Z");
  it("formats the date stamp as YYYY-MM-DD", () => {
    expect(archiveDateStamp(day)).toBe("2026-12-20");
    expect(archiveDateStamp(new Date("2026-01-05T23:59:59Z"))).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
  it("names archives customer_<slug>_<date> and numbers collisions", () => {
    expect(archivedDirName("customer_abc", day, [])).toBe("customer_abc_2026-12-20");
    expect(archivedDirName("customer_abc", day, ["customer_abc_2026-12-20"])).toBe("customer_abc_2026-12-20_2");
    expect(archivedDirName("customer_abc", day, ["customer_abc_2026-12-20", "customer_abc_2026-12-20_2"])).toBe("customer_abc_2026-12-20_3");
  });
  it("rejects unsafe folder names", () => {
    for (const bad of ["", ".", "..", "../x", "a/b", "a b", "_archived"]) expect(isSafeSegment(bad)).toBe(false);
    expect(() => archivedDirName("../evil", day, [])).toThrow();
    expect(() => restoreTarget("/srv/servers", "../evil")).toThrow();
  });
  it("builds the destination inside <root>/_archived", () => {
    const d = archiveDestination("/srv/servers", "customer_abc", day, []);
    expect(d.path).toBe(path.join("/srv/servers", "_archived", "customer_abc_2026-12-20"));
  });
  it("checks containment strictly", () => {
    expect(isInside("/srv/a", "/srv/a/b")).toBe(true);
    expect(isInside("/srv/a", "/srv/a")).toBe(false);
    expect(isInside("/srv/a", "/srv/ab/c")).toBe(false);
    expect(isInside("/srv/a", "/srv/a/../b")).toBe(false);
    expect(() => assertInside("/srv/a", "/etc/passwd")).toThrow();
  });
  it("validates stored archived paths are direct children of the archive root", () => {
    const root = "/srv/servers/_archived";
    expect(archivedChild(root, "/srv/servers/_archived/customer_abc_2026-12-20")).toBe("/srv/servers/_archived/customer_abc_2026-12-20");
    expect(() => archivedChild(root, "/srv/servers/customer_abc")).toThrow();
    expect(() => archivedChild(root, "/srv/servers/_archived/../customer_abc")).toThrow();
    expect(() => archivedChild(root, "/srv/servers/_archived/a/b")).toThrow();
    expect(() => archivedChild(root, "/srv/servers/_archived")).toThrow();
  });
  it("finds archived names for a slug", () => {
    expect(archivedNamesForSlug(["customer_abc_2026-12-20", "customer_abcd_2026-12-20", "x"], "abc")).toEqual(["customer_abc_2026-12-20"]);
  });
});

describe("restore billing plan", () => {
  const now = new Date("2026-12-20T00:00:00Z");
  const base = { billingState: "ACTIVE", expiresAt: new Date("2027-01-10T00:00:00Z"), graceEndsAt: null, monthlyPrice: 500 };
  it("keeps an active, unexpired term", () => {
    expect(planRestoreBilling(base, "KEEP", now, 7)).toMatchObject({ billingState: "ACTIVE", suspend: false, warning: null });
  });
  it("puts an expired term into grace with a warning", () => {
    const r = planRestoreBilling({ ...base, expiresAt: new Date("2026-12-01T00:00:00Z") }, "KEEP", now, 7);
    expect(r.billingState).toBe("GRACE_PERIOD");
    expect(r.suspend).toBe(true);
    expect(r.graceEndsAt?.toISOString()).toBe("2026-12-27T00:00:00.000Z");
    expect(r.warning).toMatch(/grace/);
  });
  it("lets the admin force ACTIVE and ignores free servers' expiry", () => {
    expect(planRestoreBilling({ ...base, expiresAt: new Date("2026-12-01T00:00:00Z") }, "ACTIVE", now, 7).billingState).toBe("ACTIVE");
    expect(planRestoreBilling({ ...base, monthlyPrice: 0, expiresAt: new Date("2026-12-01T00:00:00Z") }, "KEEP", now, 7).billingState).toBe("ACTIVE");
  });
});

describe("restore billing plan for trials", () => {
  const now = new Date("2026-12-20T00:00:00Z");
  const trial = { billingState: "ACTIVE", expiresAt: new Date("2026-12-10T00:00:00Z"), graceEndsAt: null, monthlyPrice: 500, isTrial: true };
  it("restores an expired trial as a trial suspended for expiry, never into paid grace", () => {
    for (const choice of ["KEEP", "ACTIVE"] as const) {
      const r = planRestoreBilling({ ...trial, trialEndsAt: new Date("2026-12-10T00:00:00Z") }, choice, now, 7);
      expect(r).toMatchObject({ billingState: "ACTIVE", graceEndsAt: null, suspend: true, suspendReason: TRIAL_EXPIRED_REASON });
      expect(r.warning).toMatch(/Keep Server/);
    }
  });
  it("leaves a trial with time left running", () => {
    expect(planRestoreBilling({ ...trial, trialEndsAt: new Date("2027-01-10T00:00:00Z") }, "KEEP", now, 7)).toMatchObject({ suspend: false, suspendReason: null, warning: null });
  });
  it("paid servers keep the payment-overdue reason", () => {
    const r = planRestoreBilling({ billingState: "ACTIVE", expiresAt: new Date("2026-12-01T00:00:00Z"), graceEndsAt: null, monthlyPrice: 500 }, "KEEP", now, 7);
    expect(r.suspendReason).toMatch(/Payment overdue/);
  });
});

describe("filesystem wrappers", () => {
  let root: string;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "archive-test-"));
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
  const day = new Date("2026-12-20T10:00:00Z");

  it("archives, lists, restores and refuses to overwrite", async () => {
    fs.mkdirSync(path.join(root, "customer_abc", "world"), { recursive: true });
    fs.writeFileSync(path.join(root, "customer_abc", "server.properties"), "motd=hi");
    const archived = await moveFolderToArchive(root, "customer_abc", day);
    expect(archived).toBe(path.join(root, "_archived", "customer_abc_2026-12-20"));
    expect(fs.existsSync(path.join(root, "customer_abc"))).toBe(false);
    expect(await listArchivedDirs(root)).toEqual(["customer_abc_2026-12-20"]);

    // same-day second archive gets a numeric suffix
    fs.mkdirSync(path.join(root, "customer_abc"));
    expect(await moveFolderToArchive(root, "customer_abc", day)).toBe(path.join(root, "_archived", "customer_abc_2026-12-20_2"));

    // restore refuses when the live folder exists
    fs.mkdirSync(path.join(root, "customer_abc"));
    await expect(restoreFolderFromArchive(root, archived!, "customer_abc")).rejects.toThrow(/already exists/);
    fs.rmdirSync(path.join(root, "customer_abc"));
    await restoreFolderFromArchive(root, archived!, "customer_abc");
    expect(fs.readFileSync(path.join(root, "customer_abc", "server.properties"), "utf8")).toBe("motd=hi");
  });

  it("returns null when a server never had a folder", async () => {
    expect(await moveFolderToArchive(root, "customer_none", day)).toBeNull();
    expect(await listArchivedDirs(root)).toEqual([]);
  });

  it("purges only folders inside _archived and refuses traversal and symlink escapes", async () => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), "outside-"));
    fs.writeFileSync(path.join(outside, "keep.txt"), "x");
    fs.mkdirSync(path.join(root, "_archived"), { recursive: true });
    fs.mkdirSync(path.join(root, "_archived", "customer_abc_2026-12-20"));
    fs.symlinkSync(outside, path.join(root, "_archived", "customer_evil_2026-12-20"));

    await expect(purgeArchivedFolder(root, path.join(root, "customer_live"))).rejects.toThrow();
    await expect(purgeArchivedFolder(root, path.join(root, "_archived", "..", "customer_live"))).rejects.toThrow();
    await expect(purgeArchivedFolder(root, path.join(root, "_archived", "customer_evil_2026-12-20"))).rejects.toThrow();
    expect(fs.existsSync(path.join(outside, "keep.txt"))).toBe(true);

    expect(await purgeArchivedFolder(root, path.join(root, "_archived", "customer_abc_2026-12-20"))).toBe(true);
    expect(fs.existsSync(path.join(root, "_archived", "customer_abc_2026-12-20"))).toBe(false);
    expect(await purgeArchivedFolder(root, path.join(root, "_archived", "customer_abc_2026-12-20"))).toBe(false);
    fs.rmSync(outside, { recursive: true, force: true });
  });

  it("resolves a live folder for download and refuses a symlink escape", async () => {
    fs.mkdirSync(path.join(root, "customer_abc"));
    expect(await realServerFolder(root, "customer_abc")).toBe(fs.realpathSync(path.join(root, "customer_abc")));
    expect(await realServerFolder(root, "customer_missing")).toBeNull();
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), "outside-"));
    fs.symlinkSync(outside, path.join(root, "customer_link"));
    await expect(realServerFolder(root, "customer_link")).rejects.toThrow();
    await expect(realServerFolder(root, "../x")).rejects.toThrow();
    fs.rmSync(outside, { recursive: true, force: true });
  });
});
