import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileStore, normalizeRel } from "@/lib/files";
import { checkImage, pathInside, safeDisplayName, MAX_TICKET_IMAGE_BYTES, MAX_UPLOAD_REQUEST_BYTES, MAX_TICKET_IMAGES, MAX_IMAGES_PER_TICKET } from "@/lib/ticket-uploads";

let hostDir: string;
const prevEnv = { HOST_SERVERS_DIR: process.env.HOST_SERVERS_DIR, AUTH_SECRET: process.env.AUTH_SECRET };

beforeAll(() => {
  hostDir = fs.mkdtempSync(path.join(os.tmpdir(), "edge-files-"));
  process.env.HOST_SERVERS_DIR = hostDir;
  process.env.AUTH_SECRET = "test-secret";
});

afterAll(() => {
  process.env.HOST_SERVERS_DIR = prevEnv.HOST_SERVERS_DIR;
  process.env.AUTH_SECRET = prevEnv.AUTH_SECRET;
  fs.rmSync(hostDir, { recursive: true, force: true });
});

describe("normalizeRel keeps every path under the server root", () => {
  it.each([
    ["", "/"],
    ["/", "/"],
    ["a/b/", "/a/b"],
    ["../../../etc/passwd", "/etc/passwd"],
    ["a/../../b", "/b"],
    ["..\\..\\windows\\system.ini", "/windows/system.ini"],
    ["./plugins/./x.yml", "/plugins/x.yml"],
  ])("normalizes %j to %j", (input, expected) => {
    expect(normalizeRel(input)).toBe(expected);
    expect(normalizeRel(input).startsWith("/")).toBe(true);
  });
});

describe("LocalFileStore refuses to read or write outside the server folder", () => {
  const server = { id: "srv-files-1", slug: "files-test", provisioner: "DOCKER", pterodactylUuid: null } as unknown as Parameters<typeof fileStore>[0];

  it("reads and writes inside the folder", async () => {
    const store = fileStore(server);
    await store.list("/");
    await store.write("/ok.txt", "hello");
    expect(await store.read("/ok.txt")).toBe("hello");
  });

  it("a traversal path resolves inside the folder, so the host file is never returned", async () => {
    const store = fileStore(server);
    await store.list("/");
    await expect(store.read("/../../../../../../../../etc/hostname")).rejects.toThrow();
    await expect(store.read("../../../../etc/passwd")).rejects.toThrow();
  });

  it("a write with traversal lands inside the folder only", async () => {
    const store = fileStore(server);
    await store.list("/");
    await store.write("/../../escape.txt", "x");
    expect(fs.existsSync(path.join(hostDir, "escape.txt"))).toBe(false);
    expect(fs.existsSync(path.join(hostDir, "..", "escape.txt"))).toBe(false);
  });

  it("refuses unlinked or external servers instead of guessing a backend", () => {
    expect(() => fileStore({ ...server, provisioner: "CRAFTY" } as Parameters<typeof fileStore>[0])).toThrow(/not linked to a game host/);
    expect(() => fileStore({ ...server, provisioner: "EXTERNAL" } as Parameters<typeof fileStore>[0])).toThrow(/externally managed/);
  });
});

describe("ticket attachment limits and checks", () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);
  const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);

  it("accepts real PNG, JPEG and WebP bytes whatever the file name says", () => {
    expect(checkImage("shot.exe", png)).toEqual({ ok: true, mime: "image/png", ext: expect.any(String) });
    expect(checkImage("pic.png", jpg)).toMatchObject({ ok: true, mime: "image/jpeg" });
    expect(checkImage("pic.jpg", webp)).toMatchObject({ ok: true, mime: "image/webp" });
  });

  it("rejects empty, oversized, and non-image bytes with a message", () => {
    expect(checkImage("a.png", new Uint8Array(0))).toMatchObject({ ok: false });
    const big = new Uint8Array(MAX_TICKET_IMAGE_BYTES + 1);
    big.set(png, 0);
    expect(checkImage("big.png", big)).toMatchObject({ ok: false, error: expect.stringMatching(/over 5 MB/) });
    expect(checkImage("doc.pdf", new Uint8Array([0x25, 0x50, 0x44, 0x46]))).toMatchObject({ ok: false, error: expect.stringMatching(/not a PNG, JPG or WebP/) });
    expect(checkImage("html.png", new TextEncoder().encode("<script>alert(1)</script>"))).toMatchObject({ ok: false });
  });

  it("request-size and count limits are the documented ones", () => {
    expect(MAX_TICKET_IMAGES).toBe(5);
    expect(MAX_UPLOAD_REQUEST_BYTES).toBe(5 * MAX_TICKET_IMAGE_BYTES + 512 * 1024);
    expect(MAX_IMAGES_PER_TICKET).toBeGreaterThan(MAX_TICKET_IMAGES);
  });

  it("display names cannot carry path parts, control characters or unbounded length", () => {
    expect(safeDisplayName("../../etc/passwd.png", "png")).toBe("passwd.png");
    expect(safeDisplayName("C:\\temp\\shot.jpg", "jpg")).toBe("shot.jpg");
    expect(safeDisplayName("<img onerror=x>.png", "png")).not.toMatch(/[<>=]/);
    expect(safeDisplayName("a".repeat(300) + ".png", "png").length).toBeLessThanOrEqual(84);
    expect(safeDisplayName("", "png")).toBe("screenshot.png");
    expect(safeDisplayName(".png", "png")).toBe("png.png"); // leading dots are stripped, so no hidden file name
  });

  it("pathInside only accepts paths inside the uploads root (no sibling-prefix escape)", () => {
    const root = path.resolve("/data/uploads");
    expect(pathInside(root, "/data/uploads/tickets/1/a.png")).toBe(path.resolve("/data/uploads/tickets/1/a.png"));
    expect(pathInside(root, "/data/uploads")).toBe(root);
    expect(pathInside(root, "/data/uploads-evil/x.png")).toBeNull();
    expect(pathInside(root, "/data/uploads/../secret.txt")).toBeNull();
    expect(pathInside(root, "/etc/passwd")).toBeNull();
  });
});
