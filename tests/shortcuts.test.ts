import { describe, expect, it } from "vitest";
import { isTypingTarget, stepSequence, SEQUENCE_TIMEOUT_MS, type SequenceState } from "@/lib/shortcuts";

const idle: SequenceState = { pending: false, at: 0 };

describe("stepSequence", () => {
  it("g then d goes to the dashboard", () => {
    const a = stepSequence(idle, "g", 1000, false);
    expect(a.state.pending).toBe(true);
    expect(stepSequence(a.state, "d", 1500, false).href).toBe("/dashboard");
  });
  it("maps w and s", () => {
    const a = stepSequence(idle, "G", 0, false).state;
    expect(stepSequence(a, "w", 10, false).href).toBe("/dashboard/wallet");
    expect(stepSequence(a, "s", 10, false).href).toBe("/dashboard/support");
  });
  it("g a only for admin/staff", () => {
    const a = stepSequence(idle, "g", 0, false).state;
    expect(stepSequence(a, "a", 10, false).href).toBeNull();
    expect(stepSequence(a, "a", 10, true).href).toBe("/admin");
  });
  it("expires after the timeout and resets on unknown keys", () => {
    const a = stepSequence(idle, "g", 0, true).state;
    expect(stepSequence(a, "d", SEQUENCE_TIMEOUT_MS + 1, true).href).toBeNull();
    const b = stepSequence(a, "x", 10, true);
    expect(b.href).toBeNull();
    expect(b.state.pending).toBe(false);
  });
});

describe("isTypingTarget", () => {
  it("detects fields", () => {
    expect(isTypingTarget({ tagName: "INPUT" })).toBe(true);
    expect(isTypingTarget({ tagName: "textarea" })).toBe(true);
    expect(isTypingTarget({ tagName: "DIV", isContentEditable: true })).toBe(true);
    expect(isTypingTarget({ tagName: "BUTTON" })).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});
