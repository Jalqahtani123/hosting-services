import { describe, expect, it } from "vitest";
import {
  assertCanDeleteUser, buildDeletionEmail, deletionNoticeText, DELETED_ACCOUNT_EMAIL, DELETION_EMAIL_SUBJECT, normalizeDeletionReason, summarizeChannels,
} from "@/lib/account-deletion";
import { buildDiscordDmPayloads, DISCORD_MAX_CONTENT } from "@/lib/discord-dm";
import { canDeleteServerRecord, isGhostOrExternal } from "@/lib/server-record";
import { ForbiddenError } from "@/lib/rbac-types";

const admin = { id: "root", role: "ADMIN" };

describe("deletion guards", () => {
  it("refuses self, the root owner, any other admin and the system tombstone", () => {
    expect(() => assertCanDeleteUser(admin, { id: "root", role: "ADMIN" }, "root")).toThrow(ForbiddenError);
    expect(() => assertCanDeleteUser({ id: "a2", role: "ADMIN" }, { id: "root", role: "ADMIN" }, "root")).toThrow(/Owner/);
    expect(() => assertCanDeleteUser(admin, { id: "a3", role: "ADMIN" }, "root")).toThrow(/Admin account/);
    expect(() => assertCanDeleteUser(admin, { id: "t", role: "USER", email: DELETED_ACCOUNT_EMAIL }, "root")).toThrow(/system account/);
  });
  it("only an admin may delete", () => {
    expect(() => assertCanDeleteUser({ id: "s", role: "STAFF" }, { id: "u", role: "USER" }, "root")).toThrow(/only the Admin/);
  });
  it("allows customers and staff", () => {
    expect(() => assertCanDeleteUser(admin, { id: "u", role: "USER", email: "u@x.com" }, "root")).not.toThrow();
    expect(() => assertCanDeleteUser(admin, { id: "s", role: "STAFF" }, "root")).not.toThrow();
  });
});

describe("reason validation", () => {
  it("needs 5-500 characters", () => {
    expect(normalizeDeletionReason("abcd").ok).toBe(false);
    expect(normalizeDeletionReason("    ab    ").ok).toBe(false);
    expect(normalizeDeletionReason("x".repeat(501)).ok).toBe(false);
    expect(normalizeDeletionReason("  Chargeback   fraud ")).toEqual({ ok: true, reason: "Chargeback fraud" });
    expect(normalizeDeletionReason(42).ok).toBe(false);
  });
});

describe("notification payloads", () => {
  it("email and DM both carry the exact sentence and the reason", () => {
    const text = "Your DriftPVP Hosting account was permanently deleted by an administrator. Reason: Abuse";
    expect(deletionNoticeText("Abuse")).toBe(text);
    expect(buildDeletionEmail("Abuse")).toEqual({ subject: DELETION_EMAIL_SUBJECT, text });
    expect(DELETION_EMAIL_SUBJECT).toBe("Your DriftPVP Hosting account was deleted");
    const dm = buildDiscordDmPayloads("1234", text);
    expect(dm.channel).toEqual({ recipient_id: "1234" });
    expect(dm.message.content).toContain("Reason: Abuse");
  });
  it("truncates to Discord's limit", () => {
    expect(buildDiscordDmPayloads("1", "x".repeat(5000)).message.content).toHaveLength(DISCORD_MAX_CONTENT);
  });
  it("summarizes delivered channels", () => {
    expect(summarizeChannels([{ channel: "email", attempted: true, delivered: false }, { channel: "discord", attempted: true, delivered: true }])).toBe("Notified by discord");
    expect(summarizeChannels([{ channel: "email", attempted: true, delivered: false }])).toMatch(/could not be notified/);
  });
});

describe("ghost / external record deletion rules", () => {
  const base = { status: "RUNNING", billingState: "ACTIVE", provisioner: "CRAFTY", isExternal: false, craftyId: "c-1" };
  it("refuses a live Crafty-linked customer server", () => {
    expect(canDeleteServerRecord(base).ok).toBe(false);
    expect(isGhostOrExternal(base)).toBe(false);
  });
  it("allows EXTERNAL, imported, unlinked and terminated servers", () => {
    expect(canDeleteServerRecord({ ...base, isExternal: true }).ok).toBe(true);
    expect(canDeleteServerRecord({ ...base, provisioner: "EXTERNAL", craftyId: null }).ok).toBe(true);
    expect(canDeleteServerRecord({ ...base, craftyId: null }).ok).toBe(true);
    expect(canDeleteServerRecord({ ...base, status: "TERMINATED" }).ok).toBe(true);
    expect(canDeleteServerRecord({ ...base, billingState: "DELETED" }).ok).toBe(true);
  });
});
