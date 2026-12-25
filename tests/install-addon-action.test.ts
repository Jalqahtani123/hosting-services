import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  server: { id: "s1", software: "FABRIC", version: "1.21.1" } as { id: string; software: string; version: string },
  lang: "en" as "en" | "ar",
  install: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/session", () => ({ requireUser: async () => ({ id: "u1", role: "USER" }) }));
vi.mock("@/lib/access", () => ({ assertServerPerm: async () => ({ server: h.server, perms: { owner: true } }), DESTRUCTIVE_STAFF_MESSAGE: "x", powerPermission: () => "power" }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/audit", () => ({ audit: async () => undefined }));
vi.mock("@/lib/i18n", async () => {
  const d = await vi.importActual<typeof import("@/lib/i18n-dict")>("@/lib/i18n-dict");
  return { getLocale: async () => h.lang, t: d.translate };
});
vi.mock("@/lib/addon-install", () => ({ installProject: h.install, browseAddons: vi.fn(), resolveResourcePack: vi.fn() }));

import { installAddon } from "@/actions/tools";
import { InstallError } from "@/lib/modpack-compat";

beforeEach(() => {
  h.server = { id: "s1", software: "FABRIC", version: "1.21.1" };
  h.lang = "en";
  h.install.mockReset();
});

const run = () => installAddon("s1", "pack", undefined, "modrinth", "modpack");

describe("installAddon modpack path", () => {
  it("turns an InstallError into a localized failure (EN and AR)", async () => {
    h.install.mockRejectedValue(new InstallError("modpack.err.wrongLoader", { loader: "Forge", mc: "1.21.1" }));
    const en = await run();
    expect(en).toMatchObject({ ok: false });
    expect(JSON.stringify(en)).toMatch(/needs a Forge server \(Minecraft 1\.21\.1\)/);
    h.lang = "ar";
    const ar = await run();
    expect(JSON.stringify(ar)).toMatch(/[\u0600-\u06FF]/);
    expect(JSON.stringify(ar)).toContain("Forge");
  });

  it("returns a localized success summary with counts", async () => {
    h.install.mockResolvedValue({ file: "p.mrpack", exact: true, version: "1", installed: 5, skipped: 2, warning: null });
    expect(await run()).toMatchObject({ ok: true, message: expect.stringContaining("5 files added, 2 client-only files skipped") });
    h.lang = "ar";
    expect(await run()).toMatchObject({ ok: true, message: expect.stringMatching(/[\u0600-\u06FF]/) });
  });

  it("rejects Vanilla before installing anything, in the visitor's language", async () => {
    h.server = { id: "s1", software: "VANILLA", version: "1.21.1" };
    expect(JSON.stringify(await run())).toMatch(/Vanilla servers can't install/);
    h.lang = "ar";
    expect(JSON.stringify(await run())).toMatch(/[\u0600-\u06FF]/);
    expect(h.install).not.toHaveBeenCalled();
  });
});
