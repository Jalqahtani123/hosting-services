import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { isValidServerIconPng, MAX_ICON_SOURCE_PIXELS } from "@/lib/dnd-helpers";
import {
  ICON_SIZE, sniffImageSize, ZOOM_MAX, ZOOM_MIN, applyTransform, baseScale, clampCenter, clampZoom, cropTransform, downscaleSteps, iconBackground, initialView, panBy, rotateView, rotatedSize, setZoom, sourceProblem,
  switchMode, zoomBy,
} from "@/lib/icon-crop";
import { toolLock } from "@/components/panel/tools";
import { DICT } from "@/lib/i18n-dict";

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");

function crc32(buf: Buffer): number {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
/** A genuine RGBA PNG of the given size, the shape canvas.toBlob("image/png") produces. */
function png(w: number, h: number): Uint8Array {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
}

describe("icon crop maths", () => {
  it("fill covers the whole frame, fit shows the whole picture", () => {
    for (const [w, h] of [[400, 200], [100, 300], [64, 64], [10, 10]] as const) {
      for (const rotation of [0, 90, 180, 270] as const) {
        const fill = { ...initialView("fill", w, h, rotation) };
        const corners = [[0, 0], [w, 0], [0, h], [w, h]].map(([x, y]) => applyTransform(cropTransform(fill, w, h), x, y));
        const xs = corners.map((c) => c.x);
        const ys = corners.map((c) => c.y);
        expect(Math.min(...xs)).toBeLessThanOrEqual(1e-6);
        expect(Math.max(...xs)).toBeGreaterThanOrEqual(ICON_SIZE - 1e-6);
        expect(Math.min(...ys)).toBeLessThanOrEqual(1e-6);
        expect(Math.max(...ys)).toBeGreaterThanOrEqual(ICON_SIZE - 1e-6);
        const fit = initialView("fit", w, h, rotation);
        const c2 = [[0, 0], [w, 0], [0, h], [w, h]].map(([x, y]) => applyTransform(cropTransform(fit, w, h), x, y));
        for (const c of c2) {
          expect(c.x).toBeGreaterThanOrEqual(-1e-6);
          expect(c.x).toBeLessThanOrEqual(ICON_SIZE + 1e-6);
          expect(c.y).toBeGreaterThanOrEqual(-1e-6);
          expect(c.y).toBeLessThanOrEqual(ICON_SIZE + 1e-6);
        }
      }
    }
  });
  it("a quarter turn clockwise moves the top-left corner to the top-right", () => {
    const v = initialView("fill", 200, 200, 90);
    const p = applyTransform(cropTransform(v, 200, 200), 0, 0);
    expect(p.x).toBeCloseTo(ICON_SIZE);
    expect(p.y).toBeCloseTo(0);
    const d = applyTransform(cropTransform(initialView("fill", 200, 200, 180), 200, 200), 0, 0);
    expect([Math.round(d.x), Math.round(d.y)]).toEqual([ICON_SIZE, ICON_SIZE]);
  });
  it("rotating swaps width and height and keeps the zoom", () => {
    expect(rotatedSize(300, 100, 90)).toEqual({ w: 100, h: 300 });
    const v = setZoom(initialView("fill", 300, 100), 3, 300, 100);
    const r = rotateView(v, 300, 100);
    expect(r.rotation).toBe(90);
    expect(r.zoom).toBe(3);
    expect(r.cx).toBeCloseTo(50);
    expect(rotateView(rotateView(rotateView(r, 300, 100), 300, 100), 300, 100).rotation).toBe(0);
  });
  it("zoom stays within limits and never produces NaN", () => {
    expect(clampZoom(0)).toBe(ZOOM_MIN);
    expect(clampZoom(99)).toBe(ZOOM_MAX);
    expect(clampZoom(Number.NaN)).toBe(ZOOM_MIN);
    let v = initialView("fill", 500, 500);
    for (let i = 0; i < 50; i++) v = zoomBy(v, 1.5, 500, 500);
    expect(v.zoom).toBe(ZOOM_MAX);
    for (let i = 0; i < 50; i++) v = zoomBy(v, 1 / 1.5, 500, 500);
    expect(v.zoom).toBe(ZOOM_MIN);
  });
  it("panning is clamped so the picture always covers the frame in fill mode", () => {
    let v = setZoom(initialView("fill", 400, 200), 2, 400, 200);
    v = panBy(v, 1e6, 1e6, 400, 200);
    const t = cropTransform(v, 400, 200);
    const tl = applyTransform(t, 0, 0);
    const br = applyTransform(t, 400, 200);
    expect(tl.x).toBeLessThanOrEqual(1e-6);
    expect(tl.y).toBeLessThanOrEqual(1e-6);
    expect(br.x).toBeGreaterThanOrEqual(ICON_SIZE - 1e-6);
    expect(br.y).toBeGreaterThanOrEqual(ICON_SIZE - 1e-6);
    expect(Number.isFinite(clampCenter({ ...v, cx: Number.NaN }, 400, 200).cx)).toBe(true);
  });
  it("drag direction: moving right reveals more of the left side", () => {
    const v = setZoom(initialView("fill", 300, 300), 2, 300, 300);
    expect(panBy(v, 10, 0, 300, 300).cx).toBeLessThan(v.cx);
  });
  it("fit mode keeps a small picture centred and switching mode resets the view", () => {
    const v = initialView("fit", 400, 100);
    expect(panBy(v, 30, 30, 400, 100).cy).toBe(50);
    expect(baseScale("fit", 400, 100)).toBeCloseTo(0.16);
    expect(switchMode(setZoom(v, 4, 400, 100), "fill", 400, 100)).toMatchObject({ mode: "fill", zoom: 1, cx: 200, cy: 50 });
  });
  it("keeps the pixel cap and the halving plan for huge pictures", () => {
    expect(sourceProblem(0, 10)).toBe("empty");
    expect(sourceProblem(Number.NaN, 10)).toBe("empty");
    expect(sourceProblem(8001, 8001)).toBe("tooBig");
    expect(8001 * 8001).toBeGreaterThan(MAX_ICON_SOURCE_PIXELS);
    expect(sourceProblem(4000, 4000)).toBeNull();
    expect(downscaleSteps(1000)).toBe(0);
    expect(downscaleSteps(4000)).toBe(2);
    expect(downscaleSteps(8000)).toBe(3);
  });
  it("accepts only #rrggbb as a background", () => {
    expect(iconBackground("#12abEF")).toBe("#12abEF");
    for (const bad of ["red", "#123", "#12345g", "url(x)", ""]) expect(iconBackground(bad)).toBeNull();
  });
});

describe("PNG output validity", () => {
  it("a 64x64 canvas PNG passes the server validation, other sizes do not", () => {
    expect(isValidServerIconPng(png(64, 64))).toBe(true);
    expect(isValidServerIconPng(png(63, 64))).toBe(false);
    expect(isValidServerIconPng(png(128, 128))).toBe(false);
    expect(isValidServerIconPng(new Uint8Array(40))).toBe(false);
  });
  it("the cropper validates its own output with the same function and renders at 64 px", () => {
    const src = read("src/components/panel/icon-cropper.tsx");
    expect(src).toContain("isValidServerIconPng(");
    expect(src).toContain("ICON_SIZE");
    expect(src).toContain('imageOrientation: "from-image"');
    expect(src).toContain("sourceProblem(");
  });
});

describe("cropper accessibility and motion", () => {
  const src = read("src/components/panel/icon-cropper.tsx");
  it("the crop area is focusable, keyboard driven and announced", () => {
    expect(src).toContain("tabIndex={0}");
    for (const key of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", '"+"', '"-"']) expect(src).toContain(key);
    expect(src).toContain('aria-live="polite"');
    expect(src).toContain("touch-none");
    expect(src).toContain("min-h-11");
  });
  it("has the rule-of-thirds grid, wheel and pinch zoom and no motion beyond what motion-reduce disables", () => {
    expect(src).toContain("start-1/3");
    expect(src).toContain("wheel");
    expect(src).toContain("pinch");
    expect(src).not.toMatch(/\banimate-(?!spin)/);
  });
  it("every cropper string exists in English and Arabic", () => {
    for (const m of src.matchAll(/\bt\(\s*[`"](panel\.tools\.icon\.[\w.${}]+)[`"]/g)) {
      const key = m[1];
      if (key.includes("${")) continue;
      expect(DICT[key], key).toBeDefined();
      expect(DICT[key].ar, key).toMatch(/[\u0600-\u06FF]/);
    }
    for (const k of ["fill", "fit"]) for (const s of ["", ".hint"]) expect(DICT[`panel.tools.icon.crop.${k}${s}`].ar).toMatch(/[\u0600-\u06FF]/);
    for (const c of ["tooBig", "empty", "decode", "encode"]) expect(DICT[`panel.tools.icon.err.${c}`].ar).toMatch(/[\u0600-\u06FF]/);
  });
});

describe("icon permission", () => {
  const ctrl = { software: "PAPER", edition: "JAVA", provisioner: "DOCKER", status: "RUNNING", billingState: "ACTIVE" } as never;
  const base = { owner: false, staff: false, power: false, console: false, consoleView: false, files: false, properties: false, schedules: false, backups: false, settings: false, billing: false, subusers: false };
  it("follows the Files permission the upload API enforces, not Properties", () => {
    expect(toolLock("icon", ctrl, { ...base, properties: true } as never)).toMatch(/Files permission/);
    expect(toolLock("icon", ctrl, { ...base, files: true } as never)).toBeNull();
    expect(read("src/app/api/servers/[id]/icon/route.ts")).toContain('guard(id, "files")');
    expect(DICT["err.tools.iconLock"].ar).toMatch(/[\u0600-\u06FF]/);
  });
});

describe("header sniffing (pixel cap before decoding)", () => {
  it("reads PNG, GIF, JPEG and WebP sizes from their headers", () => {
    expect(sniffImageSize(png(300, 200))).toEqual({ w: 300, h: 200 });
    const gif = new Uint8Array([...Buffer.from("GIF89a"), 0x2c, 0x01, 0x90, 0x00, 0, 0, 0]);
    expect(sniffImageSize(gif)).toEqual({ w: 300, h: 144 });
    // JPEG: SOI, an APP0 segment, then SOF0 (h=480, w=640)
    const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x01, 0xe0, 0x02, 0x80, 0x03, 0, 0, 0]);
    expect(sniffImageSize(jpg)).toEqual({ w: 640, h: 480 });
    const x = Buffer.alloc(30);
    x.write("RIFF", 0); x.write("WEBP", 8); x.write("VP8X", 12);
    x.writeUIntLE(1999, 24, 3); x.writeUIntLE(999, 27, 3);
    expect(sniffImageSize(new Uint8Array(x))).toEqual({ w: 2000, h: 1000 });
    const lossy = Buffer.alloc(32);
    lossy.write("RIFF", 0); lossy.write("WEBP", 8); lossy.write("VP8 ", 12);
    lossy[23] = 0x9d; lossy[24] = 0x01; lossy[25] = 0x2a; lossy.writeUInt16LE(321, 26); lossy.writeUInt16LE(123, 28);
    expect(sniffImageSize(new Uint8Array(lossy))).toEqual({ w: 321, h: 123 });
  });
  it("refuses a huge header early and returns null for unknown or truncated data", () => {
    const big = sniffImageSize(png(20000, 20000))!;
    expect(sourceProblem(big.w, big.h)).toBe("tooBig");
    expect(sniffImageSize(new TextEncoder().encode("<svg></svg>"))).toBeNull();
    expect(sniffImageSize(new Uint8Array([0xff, 0xd8, 0xff]))).toBeNull();
    expect(sniffImageSize(new Uint8Array(0))).toBeNull();
  });
  it("the cropper checks the header, releases the bitmap and drops lost pointers", () => {
    const src = read("src/components/panel/icon-cropper.tsx");
    expect(src.indexOf("sniffImageSize(")).toBeLessThan(src.indexOf("createImageBitmap(file"));
    expect(src).toContain("s.src.close()");
    expect(src).toContain("onLostPointerCapture={onPointerEnd}");
  });
});

describe("44px touch targets on small buttons", () => {
  it("every btn-sm in the cropper, icon tool, game rules card and MOTD studio carries min-h-11 and min-w-11", () => {
    for (const f of ["icon-cropper", "server-icon", "gamerules-card", "motd-studio"]) {
      const src = read(`src/components/panel/${f}.tsx`);
      const small = [...src.matchAll(/(?:btn-ghost|btn-primary) btn-sm[^"`]*/g)].map((m) => m[0]);
      expect(small.length, f).toBeGreaterThan(0);
      for (const c of small) {
        expect(c, `${f}: ${c}`).toContain("min-h-11");
        expect(c, `${f}: ${c}`).toContain("min-w-11");
      }
    }
    expect(read("src/components/panel/icon-cropper.tsx")).toContain('const iconBtn = "btn-ghost btn-sm min-h-11 min-w-11');
  });
});
