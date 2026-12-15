import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MAX_TICKET_IMAGES, checkImage, pathInside, safeDisplayName } from "@/lib/ticket-uploads";
import { applyPortLock, isServerPropertiesPath, lockedPortProperties } from "@/lib/port-lock";
import { classifyRemote } from "@/lib/skipcash";
import { LOG_CONFIG, buildContainerSpec } from "@/lib/provisioner/docker";
import { parseProperties } from "@/lib/properties";

const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const jpg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const root = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

describe("ticket image uploads", () => {
  it("accepts PNG, JPEG and WebP by their bytes and rejects the rest", () => {
    expect(checkImage("a.png", png)).toMatchObject({ ok: true, mime: "image/png", ext: "png" });
    expect(checkImage("a.png", jpg)).toMatchObject({ ok: true, mime: "image/jpeg", ext: "jpg" }); // the name does not decide
    const webp = new Uint8Array(12);
    webp.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
    expect(checkImage("w", webp)).toMatchObject({ ok: true, mime: "image/webp" });
    expect(checkImage("x.png", new TextEncoder().encode("<svg onload=alert(1)>"))).toMatchObject({ ok: false });
    expect(checkImage("empty.png", new Uint8Array())).toMatchObject({ ok: false });
    expect(checkImage("big.png", new Uint8Array(5 * 1024 * 1024 + 1).fill(1))).toMatchObject({ ok: false, error: expect.stringContaining("5 MB") });
    expect(MAX_TICKET_IMAGES).toBe(5);
  });
  it("sanitises names and keeps stored paths inside the uploads folder", () => {
    expect(safeDisplayName("../../etc/pass wd<script>.png", "png")).not.toMatch(/[\/<>]/);
    expect(safeDisplayName("", "jpg")).toBe("screenshot.jpg");
    expect(pathInside("/data/uploads", "/data/uploads/tickets/1/a.png")).toBe("/data/uploads/tickets/1/a.png");
    expect(pathInside("/data/uploads", "/data/uploads/../secret")).toBeNull();
    expect(pathInside("/data/uploads", "/etc/passwd")).toBeNull();
  });
  it("stores files outside public/ and serves them only through the authenticated route", () => {
    const upload = read("src/app/api/tickets/attachments/route.ts");
    expect(upload).toContain("uploadsRoot()");
    expect(upload).not.toMatch(/join\([^)]*["']public["']/);
    const serve = read("src/app/api/tickets/attachments/[id]/route.ts");
    expect(serve).toContain("getSessionUser");
    expect(serve).toContain("att.ticket.userId !== user.id");
  });
});

describe("server.properties port lock", () => {
  const java = { software: "PAPER", provisioner: "DOCKER", port: 25612 } as const;
  const bedrock = { software: "BEDROCK", provisioner: "DOCKER", port: 19170 } as const;
  it("puts the assigned port back and leaves other settings alone", () => {
    const text = "#comment\nmotd=Hi\nserver-port=25999\nmax-players=10\n";
    const out = applyPortLock(text, java);
    expect(parseProperties(out)["server-port"]).toBe("25565"); // container port, published on the database-assigned host port
    expect(parseProperties(out).motd).toBe("Hi");
    expect(out).toContain("#comment");
    expect(applyPortLock(out, java)).toBe(out);
    expect(lockedPortProperties({ ...java, provisioner: "CRAFTY" })["server-port"]).toBe("25612");
  });
  it("locks server-port and server-portv4 on Bedrock", () => {
    const out = applyPortLock("server-port=1234\nserver-portv4=1235\nserver-portv6=1236\n", bedrock);
    expect(parseProperties(out)).toMatchObject({ "server-port": "19132", "server-portv4": "19132", "server-portv6": "19133" });
  });
  it("recognises the file however the path is written", () => {
    for (const p of ["/server.properties", "server.properties", "./a/../server.properties", "\\Server.Properties"]) expect(isServerPropertiesPath(p)).toBe(true);
    for (const p of ["/plugins/server.properties", "/server.properties.bak", "/"]) expect(isServerPropertiesPath(p)).toBe(false);
  });
});

describe("docker containers", () => {
  it("rotate logs at 10 MB x 3 files", () => {
    expect(LOG_CONFIG).toEqual({ Type: "json-file", Config: { "max-size": "10m", "max-file": "3" } });
    const spec = buildContainerSpec({ id: "s", ownerId: "u", name: "a", slug: "a", ramGb: 2, cpuCores: 1, vcpuCount: 1, software: "PAPER", version: "1.21.4", port: 25600, bedrockEnabled: false } as never);
    expect(spec.HostConfig.LogConfig).toEqual(LOG_CONFIG);
  });
});

describe("SkipCash verification", () => {
  it("never treats an unreachable or unknown answer as paid", () => {
    expect(classifyRemote(null)).toBe("unverified");
    expect(classifyRemote({ statusId: 2 })).toBe("paid");
    expect(classifyRemote({ statusId: 1 })).toBe("pending");
    for (const s of [3, 4, 5]) expect(classifyRemote({ statusId: s })).toBe("failed");
    expect(classifyRemote({ statusId: 6 })).toBe("pending");
  });
  it("the webhook credits only through the verified path, and the redirect never credits", () => {
    const hook = read("src/app/api/webhooks/skipcash/route.ts");
    expect(hook).toContain("verifyAndSettleSkipCash");
    expect(hook).not.toContain("settleOnlinePayment(");
    expect(read("src/lib/payments.ts")).toMatch(/verifyAndSettleSkipCash[\s\S]*fetchSkipCashPayment/);
  });
});

describe("build and policy pages", () => {
  it("builds amd64 only, with no emulation", () => {
    const wf = read(".github/workflows/docker.yml");
    expect(wf).not.toMatch(/arm64|qemu/i);
    expect(wf.match(/platforms: linux\/amd64$/gm)).toHaveLength(2);
  });
  it("has terms, privacy and refunds pages, linked from the footer and checkout", () => {
    for (const p of ["terms", "privacy", "refunds"]) {
      const src = read(`src/app/(store)/${p}/page.tsx`);
      expect(src).not.toContain("—");
      expect(read("src/app/(store)/layout.tsx")).toContain(`href="/${p}"`);
    }
    expect(read("src/components/order/order-wizard.tsx")).toContain("PolicyNotice");
    expect(read("src/components/wallet/topup-modal.tsx")).toContain("PolicyNotice");
  });
});
