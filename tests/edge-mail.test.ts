import { beforeEach, describe, expect, it, vi } from "vitest";

const nm = vi.hoisted(() => ({ sendMail: vi.fn(), createTransport: vi.fn() }));
vi.mock("nodemailer", () => ({
  default: {
    createTransport: (...args: unknown[]) => {
      nm.createTransport(...args);
      return { sendMail: nm.sendMail };
    },
  },
}));

import { cleanEnv, sendMail, smtpSettings } from "@/lib/mail";

beforeEach(() => {
  nm.sendMail.mockReset();
  nm.createTransport.mockClear();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("smtpSettings edge inputs", () => {
  it("is null without a host, even with credentials", () => {
    expect(smtpSettings({ SMTP_USER: "a@b.c", SMTP_PASS: "x" })).toBeNull();
    expect(smtpSettings({ SMTP_HOST: "   " })).toBeNull();
    expect(smtpSettings({ SMTP_HOST: '""' })).toBeNull();
  });

  it("uses 587 for blank, non-numeric, fractional, negative, zero and out-of-range ports", () => {
    for (const p of ["", "abc", "1.5", "-1", "0", "70000", "25610abc", "NaN", "Infinity"]) {
      expect(smtpSettings({ SMTP_HOST: "smtp.example.test", SMTP_PORT: p })?.port).toBe(587);
    }
  });

  it("keeps a valid explicit port and infers secure from 465", () => {
    expect(smtpSettings({ SMTP_HOST: "h", SMTP_PORT: "465" })).toMatchObject({ port: 465, secure: true });
    expect(smtpSettings({ SMTP_HOST: "h", SMTP_PORT: "2525" })).toMatchObject({ port: 2525, secure: false });
    expect(smtpSettings({ SMTP_HOST: "h", SMTP_PORT: "65535" })?.port).toBe(65535);
  });

  it("honours SMTP_SECURE case-insensitively and with stray quotes", () => {
    expect(smtpSettings({ SMTP_HOST: "h", SMTP_PORT: "587", SMTP_SECURE: '"TRUE"' })?.secure).toBe(true);
    expect(smtpSettings({ SMTP_HOST: "h", SMTP_PORT: "465", SMTP_SECURE: "false" })?.secure).toBe(false);
  });

  it("omits auth unless BOTH user and password are present", () => {
    expect(smtpSettings({ SMTP_HOST: "h", SMTP_USER: "a@b.c" })?.auth).toBeUndefined();
    expect(smtpSettings({ SMTP_HOST: "h", SMTP_PASS: "x" })?.auth).toBeUndefined();
    expect(smtpSettings({ SMTP_HOST: "h", SMTP_USER: "a@b.c", SMTP_PASS: "   " })?.auth).toBeUndefined();
  });

  it("accepts SMTP_PASSWORD as the alias for SMTP_PASS", () => {
    expect(smtpSettings({ SMTP_HOST: "h", SMTP_USER: "a@b.c", SMTP_PASSWORD: '"p w"' })?.auth).toEqual({ user: "a@b.c", pass: "p w" });
  });

  it("falls back From to the user, then to noreply@localhost", () => {
    expect(smtpSettings({ SMTP_HOST: "h", SMTP_USER: "a@b.c" })?.from).toBe("a@b.c");
    expect(smtpSettings({ SMTP_HOST: "h" })?.from).toBe("noreply@localhost");
    expect(smtpSettings({ SMTP_HOST: "h", SMTP_FROM: "Name <n@b.c>" })?.from).toBe("Name <n@b.c>");
  });

  it("cleanEnv trims whitespace and removes exactly one pair of quotes", () => {
    expect(cleanEnv(undefined)).toBe("");
    expect(cleanEnv("  'x'  ")).toBe("x");
    expect(cleanEnv('"\'x\'"')).toBe("'x'");
    expect(cleanEnv('"unterminated')).toBe('"unterminated');
  });
});

describe("sendMail never throws", () => {
  const configured = { SMTP_HOST: "smtp.example.test", SMTP_PORT: "587", SMTP_USER: "u@example.test", SMTP_PASS: "secret" };
  const env = process.env;

  beforeEach(() => {
    process.env = { ...env, ...configured };
  });

  it("returns delivered:false without an error when SMTP is not configured (and logs the message)", async () => {
    process.env = { ...env, SMTP_HOST: "" };
    await expect(sendMail("a@b.c", "s", "t")).resolves.toEqual({ delivered: false });
    expect(nm.createTransport).not.toHaveBeenCalled();
    process.env = env;
  });

  it("reports success and passes bounded connection timeouts to nodemailer", async () => {
    nm.sendMail.mockResolvedValueOnce({ messageId: "1" });
    await expect(sendMail("a@b.c", "s", "t")).resolves.toEqual({ delivered: true });
    const opts = nm.createTransport.mock.calls[0][0] as Record<string, unknown>;
    expect(opts).toMatchObject({ host: "smtp.example.test", port: 587, auth: { user: "u@example.test", pass: "secret" } });
    expect(opts.connectionTimeout).toBe(15_000);
    expect(opts.greetingTimeout).toBe(10_000);
    expect(opts.socketTimeout).toBe(20_000);
  });

  it.each([
    ["EAUTH", Object.assign(new Error("Invalid login: 535 5.7.8"), { code: "EAUTH" })],
    ["ECONNREFUSED", Object.assign(new Error("connect ECONNREFUSED 10.0.0.1:587"), { code: "ECONNREFUSED" })],
    ["ETIMEDOUT", Object.assign(new Error("Connection timeout"), { code: "ETIMEDOUT" })],
    ["ESOCKET", Object.assign(new Error("socket closed"), { code: "ESOCKET" })],
  ])("maps %s to a short error code", async (code, err) => {
    nm.sendMail.mockRejectedValueOnce(err);
    const r = await sendMail("a@b.c", "s", "t");
    expect(r).toEqual({ delivered: false, error: code });
  });

  it("falls back to SEND_FAILED for errors without a code, and for thrown non-Errors", async () => {
    nm.sendMail.mockRejectedValueOnce(new Error("boom"));
    expect(await sendMail("a@b.c", "s", "t")).toEqual({ delivered: false, error: "SEND_FAILED" });
    nm.sendMail.mockRejectedValueOnce("plain string");
    expect(await sendMail("a@b.c", "s", "t")).toEqual({ delivered: false, error: "SEND_FAILED" });
    nm.sendMail.mockRejectedValueOnce(undefined);
    expect(await sendMail("a@b.c", "s", "t")).toEqual({ delivered: false, error: "SEND_FAILED" });
  });

  it("catches a transport that cannot even be created", async () => {
    nm.createTransport.mockImplementationOnce(() => {
      throw new Error("invalid transport options");
    });
    await expect(sendMail("a@b.c", "s", "t")).resolves.toEqual({ delivered: false, error: "SEND_FAILED" });
  });

  it("never exposes the SMTP password in the returned result", async () => {
    nm.sendMail.mockRejectedValueOnce(Object.assign(new Error("Invalid login for secret"), { code: "EAUTH" }));
    const r = await sendMail("a@b.c", "s", "t");
    expect(JSON.stringify(r)).not.toContain("secret");
  });
});
