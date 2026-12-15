import { describe, expect, it } from "vitest";
import { archivedDirMatchesSlug, containerNameForSlug, folderNameForSlug, RESERVED_SLUGS, sanitizeSlug, slugFromName, validateSlug } from "@/lib/server-slug";

describe("sanitizeSlug", () => {
  it("lowercases, maps spaces and hyphens to underscores, strips the rest, collapses and trims", () => {
    expect(sanitizeSlug("My Cool-Server!")).toBe("my_cool_server");
    expect(sanitizeSlug("  --Hello   World--  ")).toBe("hello_world");
    expect(sanitizeSlug("a___b")).toBe("a_b");
    expect(sanitizeSlug("Ünïcode ★ Name")).toBe("unicode_name");
    expect(sanitizeSlug("../../etc/passwd")).toBe("etcpasswd");
    expect(sanitizeSlug("***")).toBe("");
  });
  it("cuts to 24 characters without leaving a trailing underscore", () => {
    const s = sanitizeSlug("abcdefghij klmnopqrstuvwxyz extra");
    expect(s.length).toBeLessThanOrEqual(24);
    expect(s.endsWith("_")).toBe(false);
    expect(sanitizeSlug("abcdefghijklmnopqrstuvw xyz")).toBe("abcdefghijklmnopqrstuvw");
  });
});

describe("validateSlug", () => {
  it("accepts 3-24 chars of [a-z0-9_]", () => {
    expect(validateSlug("abc")).toBeNull();
    expect(validateSlug("a".repeat(24))).toBeNull();
    expect(validateSlug("my_world_2")).toBeNull();
  });
  it("rejects bad lengths, characters and edge underscores", () => {
    expect(validateSlug("ab")).not.toBeNull();
    expect(validateSlug("a".repeat(25))).not.toBeNull();
    expect(validateSlug("Abc")).not.toBeNull();
    expect(validateSlug("a-b")).not.toBeNull();
    expect(validateSlug("_abc")).not.toBeNull();
    expect(validateSlug("abc_")).not.toBeNull();
  });
  it("rejects reserved names", () => {
    for (const r of ["admin", "system", "archived", "root", "velocity"]) expect(validateSlug(r)).toMatch(/reserved/);
    expect(RESERVED_SLUGS.has("_archived")).toBe(false); // underscore-led names are already refused by the shape rule
    expect(validateSlug("_archived")).not.toBeNull();
  });
});

describe("slugFromName / naming", () => {
  it("combines both steps", () => {
    expect(slugFromName("My Survival").error).toBeNull();
    expect(slugFromName("My Survival").slug).toBe("my_survival");
    expect(slugFromName("!!").error).not.toBeNull();
    expect(slugFromName("Admin").error).toMatch(/reserved/);
  });
  it("builds folder and container names", () => {
    expect(folderNameForSlug("my_world")).toBe("customer_my_world");
    expect(containerNameForSlug("my_world")).toBe("driftpvp_customer_my_world");
  });
  it("recognises archived directories of a slug only", () => {
    expect(archivedDirMatchesSlug("customer_my_world_2026-12-20", "my_world")).toBe(true);
    expect(archivedDirMatchesSlug("customer_my_world_2026-12-20_2", "my_world")).toBe(true);
    expect(archivedDirMatchesSlug("customer_my_world_two_2026-12-20", "my_world")).toBe(false);
    expect(archivedDirMatchesSlug("customer_my_world_old", "my_world")).toBe(false);
  });
});
