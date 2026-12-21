import { describe, expect, it } from "vitest";
import zlib from "node:zlib";
import {
  RESTORE_CONFIRM_PHRASE,
  ZIP_MAX_ENTRIES,
  checkZipEntries,
  containFit,
  isRestoreConfirmed,
  isRestorePhrase,
  isValidServerIconPng,
  moveByOffset,
  reorder,
  restoreBlockReason,
  safeRelativePath,
} from "@/lib/dnd-helpers";
import { ZipError, extractZipToStore, planExtraction } from "@/lib/zip-extract";

/** Minimal zip writer (stored or deflated) so the tests can craft hostile archives. */
function makeZip(files: { name: string; data?: string; deflate?: boolean; symlink?: boolean }[]): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const raw = Buffer.from(f.data ?? "");
    const body = f.deflate ? zlib.deflateRawSync(raw) : raw;
    const name = Buffer.from(f.name);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(f.deflate ? 8 : 0, 8);
    lh.writeUInt32LE(body.length, 18);
    lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(name.length, 26);
    const local = Buffer.concat([lh, name, body]);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(f.symlink ? 3 << 8 : 0, 4);
    ch.writeUInt16LE(f.deflate ? 8 : 0, 10);
    ch.writeUInt32LE(body.length, 20);
    ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(name.length, 28);
    ch.writeUInt32LE(f.symlink ? (0xa1ff << 16) >>> 0 : 0, 38);
    ch.writeUInt32LE(offset, 42);
    central.push(Buffer.concat([ch, name]));
    locals.push(local);
    offset += local.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

function fakeStore() {
  const files = new Map<string, string>();
  const dirs: string[] = [];
  return {
    files,
    dirs,
    async upload(dir: string, name: string, data: Buffer) {
      files.set(`${dir === "/" ? "" : dir}/${name}`, data.toString());
    },
    async mkdir(dir: string, name: string) {
      dirs.push(`${dir === "/" ? "" : dir}/${name}`);
    },
  };
}

describe("reorder helpers", () => {
  it("moves an item and ignores bad indexes", () => {
    expect(reorder(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(reorder(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(reorder(["a", "b"], 5, 0)).toEqual(["a", "b"]);
    expect(reorder(["a", "b"], 0, -1)).toEqual(["a", "b"]);
  });
  it("moves by one step and stops at the ends", () => {
    expect(moveByOffset(["a", "b", "c"], "b", -1)).toEqual(["b", "a", "c"]);
    expect(moveByOffset(["a", "b", "c"], "b", 1)).toEqual(["a", "c", "b"]);
    expect(moveByOffset(["a", "b", "c"], "a", -1)).toEqual(["a", "b", "c"]);
    expect(moveByOffset(["a", "b", "c"], "c", 1)).toEqual(["a", "b", "c"]);
    expect(moveByOffset(["a"], "zzz", 1)).toEqual(["a"]);
  });
});

describe("server icon math", () => {
  it("fits wide, tall and square images inside 64x64 without stretching", () => {
    expect(containFit(128, 64)).toEqual({ dx: 0, dy: 16, dw: 64, dh: 32 });
    expect(containFit(64, 256)).toEqual({ dx: 24, dy: 0, dw: 16, dh: 64 });
    expect(containFit(500, 500)).toEqual({ dx: 0, dy: 0, dw: 64, dh: 64 });
    expect(containFit(16, 16)).toEqual({ dx: 0, dy: 0, dw: 64, dh: 64 });
  });
  it("refuses empty or absurdly large sources", () => {
    expect(containFit(0, 10)).toBeNull();
    expect(containFit(Number.NaN, 10)).toBeNull();
    expect(containFit(20000, 20000)).toBeNull();
  });
  it("accepts only a real 64x64 PNG", () => {
    const png = Buffer.alloc(40);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png);
    png.write("IHDR", 12);
    png.writeUInt32BE(64, 16);
    png.writeUInt32BE(64, 20);
    expect(isValidServerIconPng(png)).toBe(true);
    png.writeUInt32BE(65, 20);
    expect(isValidServerIconPng(png)).toBe(false);
    expect(isValidServerIconPng(Buffer.from("not a png at all, just text padding here...."))).toBe(false);
  });
});

describe("zip path validation", () => {
  it("rejects traversal and absolute paths", () => {
    for (const bad of ["../evil.txt", "a/../../evil", "/etc/passwd", "C:/x", "a\\b", "a/./b", "", "a//b", "x\0y"]) expect(safeRelativePath(bad)).toBeNull();
  });
  it("accepts normal and folder entries", () => {
    expect(safeRelativePath("world/region/r.0.0.mca")).toBe("world/region/r.0.0.mca");
    expect(safeRelativePath("plugins/")).toBe("plugins");
  });
  it("enforces entry and size caps", () => {
    expect(checkZipEntries([])).toMatch(/empty/);
    expect(checkZipEntries(Array.from({ length: ZIP_MAX_ENTRIES + 1 }, (_, i) => ({ name: `f${i}`, size: 1 })))).toMatch(/entries/);
    expect(checkZipEntries([{ name: "big.bin", size: 300 * 1024 * 1024 }])).toMatch(/too large/);
    expect(checkZipEntries([1, 2, 3, 4, 5].map((i) => ({ name: `f${i}`, size: 250 * 1024 * 1024 })))).toMatch(/1 GB/);
    expect(checkZipEntries([{ name: "ok.txt", size: 10 }])).toBeNull();
  });
});

describe("extract API core (zip-slip safe)", () => {
  it("rejects an archive with a traversal path before writing anything", async () => {
    const store = fakeStore();
    const zip = makeZip([{ name: "fine.txt", data: "x" }, { name: "../../evil.txt", data: "pwn" }]);
    await expect(extractZipToStore(store, "/plugins", zip)).rejects.toBeInstanceOf(ZipError);
    expect(store.files.size).toBe(0);
  });
  it("rejects absolute paths, symlinks and garbage", () => {
    expect(() => planExtraction(makeZip([{ name: "/etc/cron.d/x", data: "x" }]))).toThrow(ZipError);
    expect(() => planExtraction(makeZip([{ name: "link", data: "/etc/passwd", symlink: true }]))).toThrow(/symbolic/);
    expect(() => planExtraction(Buffer.from("definitely not a zip"))).toThrow(ZipError);
  });
  it("extracts stored and deflated files into nested folders", async () => {
    const store = fakeStore();
    const zip = makeZip([
      { name: "pack/", data: "" },
      { name: "pack/a.txt", data: "hello" },
      { name: "pack/sub/b.txt", data: "world".repeat(50), deflate: true },
      { name: "__MACOSX/pack/._a.txt", data: "junk" },
    ]);
    expect(await extractZipToStore(store, "/", zip)).toBe(2);
    expect(store.files.get("/pack/a.txt")).toBe("hello");
    expect(store.files.get("/pack/sub/b.txt")).toBe("world".repeat(50));
    expect(store.files.has("/__MACOSX/pack/._a.txt")).toBe(false);
  });
  it("lets the caller guard files as they are written", async () => {
    const store = fakeStore();
    await extractZipToStore(store, "/", makeZip([{ name: "server.properties", data: "server-port=1" }]), (rel, d) => (rel === "server.properties" ? Buffer.from("server-port=25600") : d));
    expect(store.files.get("/server.properties")).toBe("server-port=25600");
  });
  it("stops a zip whose entry inflates beyond its declared size", () => {
    const zip = makeZip([{ name: "bomb.txt", data: "a".repeat(5000), deflate: true }]);
    // lie about the uncompressed size in the central directory (offset of cd = after local data)
    const cd = zip.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    zip.writeUInt32LE(10, cd + 24);
    return expect(extractZipToStore(fakeStore(), "/", zip)).rejects.toBeInstanceOf(ZipError);
  });
});

describe("restore confirmation", () => {
  it("only an explicit true flag counts", () => {
    expect(isRestoreConfirmed("true")).toBe(true);
    for (const v of [null, undefined, "", "false", "1", "yes", true]) expect(isRestoreConfirmed(v)).toBe(false);
  });
  it("type-to-confirm phrase", () => {
    expect(isRestorePhrase(` ${RESTORE_CONFIRM_PHRASE.toLowerCase()} `)).toBe(true);
    expect(isRestorePhrase("restor")).toBe(false);
  });
  it("explains why a drop is blocked", () => {
    const ok = { canBackups: true, billingState: "ACTIVE", suspendedReason: null, status: "RUNNING", isExternal: false };
    expect(restoreBlockReason(ok)).toBeNull();
    expect(restoreBlockReason({ ...ok, canBackups: false })).toMatch(/permission/);
    expect(restoreBlockReason({ ...ok, billingState: "GRACE_PERIOD" })).toMatch(/locked/);
    expect(restoreBlockReason({ ...ok, suspendedReason: "abuse" })).toMatch(/suspended/);
    expect(restoreBlockReason({ ...ok, status: "INSTALLING" })).toMatch(/installing/);
    expect(restoreBlockReason({ ...ok, isExternal: true })).toMatch(/external/i);
  });
});
