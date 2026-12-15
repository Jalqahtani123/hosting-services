import { describe, expect, it } from "vitest";
import { assertServerUpdateAllowed, SERVER_NAME_LOCKED_MESSAGE, withoutIdentityFields } from "@/lib/server-immutable";

describe("server identity guard", () => {
  it("allows ordinary updates", () => {
    expect(() => assertServerUpdateAllowed({ ramGb: 4, monthlyPrice: 10 })).not.toThrow();
    expect(() => assertServerUpdateAllowed({ name: undefined, ramGb: 4 })).not.toThrow();
  });
  it("refuses any change to name or slug", () => {
    expect(() => assertServerUpdateAllowed({ name: "New" })).toThrow(SERVER_NAME_LOCKED_MESSAGE);
    expect(() => assertServerUpdateAllowed({ slug: "other" })).toThrow();
    expect(() => assertServerUpdateAllowed({ slug: null })).toThrow();
  });
  it("tolerates a payload that repeats the current value", () => {
    expect(() => assertServerUpdateAllowed({ name: "Same", slug: "same" }, { name: "Same", slug: "same" })).not.toThrow();
    expect(() => assertServerUpdateAllowed({ name: "Different" }, { name: "Same", slug: "same" })).toThrow();
  });
  it("strips identity fields from a form payload", () => {
    expect(withoutIdentityFields({ name: "x", slug: "y", ramGb: 2 })).toEqual({ ramGb: 2 });
  });
});
