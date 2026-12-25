import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { notifyTopupRequest, resetTopupWebhookNotice } from "@/lib/topup-webhook";

const URL_OK = "https://discord.com/api/webhooks/123/abc";
const embed = { code: "DP-7K3M", name: "Sam", email: "cust@example.com", amountMinor: 5000, method: "BANK_TRANSFER" as const, currency: "QAR", adminUrl: "https://panel.example.test/admin" };

let warn: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;
const fetchMock = vi.fn();

beforeEach(() => {
  resetTopupWebhookNotice();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  error = vi.spyOn(console, "error").mockImplementation(() => undefined);
  delete process.env.DISCORD_TOPUP_WEBHOOK_URL;
});
afterEach(() => {
  vi.unstubAllGlobals();
  warn.mockRestore();
  error.mockRestore();
  delete process.env.DISCORD_TOPUP_WEBHOOK_URL;
});

describe("notifyTopupRequest", () => {
  it("skips silently when DISCORD_TOPUP_WEBHOOK_URL is unset and logs only once", async () => {
    expect(await notifyTopupRequest(embed, "DriftPVP")).toBe("skipped");
    expect(await notifyTopupRequest(embed, "DriftPVP")).toBe("skipped");
    expect(await notifyTopupRequest(embed, "DriftPVP")).toBe("skipped");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain("DISCORD_TOPUP_WEBHOOK_URL");
  });

  it("posts a rich embed with code, customer, amount, method, PENDING status and the /admin link", async () => {
    process.env.DISCORD_TOPUP_WEBHOOK_URL = URL_OK;
    fetchMock.mockResolvedValue({ ok: true });
    expect(await notifyTopupRequest(embed, "DriftPVP")).toBe("sent");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, { method: string; headers: Record<string, string>; body: string }];
    expect(url).toBe(URL_OK);
    expect(init.method).toBe("POST");
    expect(init.headers["Content-Type"]).toBe("application/json");
    const body = JSON.parse(init.body);
    expect(body.username).toBe("DriftPVP");
    const e = body.embeds[0];
    expect(e.title).toContain("DP-7K3M");
    expect(e.description).toContain("https://panel.example.test/admin");
    const f = Object.fromEntries(e.fields.map((x: { name: string; value: string }) => [x.name, x.value]));
    expect(f["Order Code"]).toBe("DP-7K3M");
    expect(f["Customer"]).toBe("Sam\ncust@example.com");
    expect(f["Requested Amount"]).toBe("50 QAR");
    expect(f["Method"]).toBe("Website ticket");
    expect(f["Status"]).toBe("PENDING");
    expect(f["Review"]).toBe("https://panel.example.test/admin");
  });

  it("a network failure is logged and swallowed, never thrown", async () => {
    process.env.DISCORD_TOPUP_WEBHOOK_URL = URL_OK;
    fetchMock.mockRejectedValue(new Error("ECONNRESET"));
    await expect(notifyTopupRequest(embed, "DriftPVP")).resolves.toBe("failed");
    expect(error).toHaveBeenCalled();
  });

  it("a Discord error response or a non-Discord URL counts as failed without throwing", async () => {
    process.env.DISCORD_TOPUP_WEBHOOK_URL = URL_OK;
    fetchMock.mockResolvedValue({ ok: false, status: 429 });
    expect(await notifyTopupRequest(embed, "DriftPVP")).toBe("failed");
    fetchMock.mockClear();
    process.env.DISCORD_TOPUP_WEBHOOK_URL = "https://evil.example.com/hook";
    expect(await notifyTopupRequest(embed, "DriftPVP")).toBe("failed");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
