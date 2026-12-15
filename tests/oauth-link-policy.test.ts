import { describe, expect, it } from "vitest";
import { shouldBlockOAuthLink } from "@/lib/oauth-link-policy";

const base = { provider: "google", hasExistingAccount: false, targetRole: "ADMIN", sessionUserId: null, targetUserId: "admin-1" };

describe("shouldBlockOAuthLink", () => {
  it("blocks a signed-out email-match onto an admin", () => {
    expect(shouldBlockOAuthLink(base)).toBe(true);
    expect(shouldBlockOAuthLink({ ...base, provider: "apple" })).toBe(true);
  });
  it("blocks when a different user is signed in", () => {
    expect(shouldBlockOAuthLink({ ...base, sessionUserId: "user-2" })).toBe(true);
  });
  it("allows the admin to link manually while signed in as themselves", () => {
    expect(shouldBlockOAuthLink({ ...base, sessionUserId: "admin-1" })).toBe(false);
  });
  it("allows an already-linked provider account (normal admin login)", () => {
    expect(shouldBlockOAuthLink({ ...base, hasExistingAccount: true })).toBe(false);
  });
  it("never blocks non-admin targets or unknown emails", () => {
    expect(shouldBlockOAuthLink({ ...base, targetRole: "USER" })).toBe(false);
    expect(shouldBlockOAuthLink({ ...base, targetRole: "STAFF" })).toBe(false);
    expect(shouldBlockOAuthLink({ ...base, targetRole: null, targetUserId: null })).toBe(false);
  });
});
