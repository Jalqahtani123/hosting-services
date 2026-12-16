import "server-only";
import https from "node:https";
import { createHash } from "node:crypto";
import dns from "node:dns";
import path from "node:path";
import type { LookupFunction } from "node:net";
import { isPrivateIp } from "./net-guard";

const MAX_BYTES = Number(process.env.MAX_UPLOAD_MB ?? 512) * 1024 * 1024;

/** DNS lookup that refuses private / internal addresses at connect time (also defeats DNS rebinding). */
const safeLookup: LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return (callback as (e: Error | null, a: string, f: number) => void)(err, "", 4);
    const list = (Array.isArray(addresses) ? addresses : [addresses]) as dns.LookupAddress[];
    const bad = list.find((a) => isPrivateIp(a.address));
    if (bad || !list.length) return (callback as (e: Error | null, a: string, f: number) => void)(new Error("That address points to a private network, only public download links are allowed"), "", 4);
    if ((options as dns.LookupOptions).all) return (callback as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, list);
    (callback as (e: null, a: string, f: number) => void)(null, list[0].address, list[0].family);
  });
};

function get(url: URL): Promise<import("node:http").IncomingMessage> {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { lookup: safeLookup, timeout: 30_000, headers: { "User-Agent": "mc-hosting-panel/1.0 (direct URL import)" } }, resolve);
    req.on("timeout", () => req.destroy(new Error("The download timed out")));
    req.on("error", reject);
  });
}

export function fileNameFrom(url: URL, disposition?: string | string[]): string {
  const d = Array.isArray(disposition) ? disposition[0] : disposition;
  const m = d?.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
  const raw = m ? decodeURIComponent(m[1]) : decodeURIComponent(path.posix.basename(url.pathname));
  return raw.replace(/[^\w.\- ]/g, "_").slice(0, 120);
}

/** Downloads a public .jar / .zip over HTTPS (max 3 redirects, size-capped while streaming). */
export async function downloadFromUrl(input: string): Promise<{ name: string; data: Buffer }> {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new Error("That doesn't look like a link");
  }
  for (let hop = 0; hop <= 3; hop++) {
    if (url.protocol !== "https:") throw new Error("Only https:// links are allowed");
    if (url.username || url.password) throw new Error("Links with passwords aren't allowed");
    const res = await get(url);
    if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
      res.resume();
      url = new URL(res.headers.location, url);
      continue;
    }
    if (res.statusCode !== 200) {
      res.resume();
      throw new Error(`The server answered ${res.statusCode}`);
    }
    const name = fileNameFrom(url, res.headers["content-disposition"]);
    if (!/\.(jar|zip)$/i.test(name)) {
      res.resume();
      throw new Error("Only .jar (plugins/mods) and .zip (worlds/modpacks) files can be imported");
    }
    const declared = Number(res.headers["content-length"] ?? 0);
    if (declared > MAX_BYTES) {
      res.resume();
      throw new Error(`File is larger than the ${MAX_BYTES / 1024 / 1024} MB limit`);
    }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of res) {
      size += (chunk as Buffer).length;
      if (size > MAX_BYTES) {
        res.destroy();
        throw new Error(`File is larger than the ${MAX_BYTES / 1024 / 1024} MB limit`);
      }
      chunks.push(chunk as Buffer);
    }
    return { name, data: Buffer.concat(chunks) };
  }
  throw new Error("Too many redirects");
}

/** Streams a public https file through the same private-network guard and returns its SHA-1 (resource packs). Must be a zip. */
export async function sha1OfRemoteZip(input: string, maxBytes: number): Promise<{ sha1: string; bytes: number }> {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new Error("That doesn't look like a link");
  }
  for (let hop = 0; hop <= 3; hop++) {
    if (url.protocol !== "https:") throw new Error("Only https:// links are allowed");
    if (url.username || url.password) throw new Error("Links with passwords aren't allowed");
    const res = await get(url);
    if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
      res.resume();
      url = new URL(res.headers.location, url);
      continue;
    }
    if (res.statusCode !== 200) {
      res.resume();
      throw new Error(`The link answered ${res.statusCode}. Make sure it is public and points straight to the .zip file`);
    }
    if (Number(res.headers["content-length"] ?? 0) > maxBytes) {
      res.resume();
      throw new Error(`The pack is larger than ${Math.round(maxBytes / 1024 / 1024)} MB, Minecraft won't load it`);
    }
    const hash = createHash("sha1");
    let size = 0;
    let first = true;
    for await (const chunk of res) {
      const buf = chunk as Buffer;
      if (first) {
        first = false;
        if (buf.length < 2 || buf[0] !== 0x50 || buf[1] !== 0x4b) {
          res.destroy();
          throw new Error("That link is not a .zip file (it may be a web page). Use a direct download link");
        }
      }
      size += buf.length;
      if (size > maxBytes) {
        res.destroy();
        throw new Error(`The pack is larger than ${Math.round(maxBytes / 1024 / 1024)} MB, Minecraft won't load it`);
      }
      hash.update(buf);
    }
    if (!size) throw new Error("The link returned an empty file");
    return { sha1: hash.digest("hex"), bytes: size };
  }
  throw new Error("Too many redirects");
}
