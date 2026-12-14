import "server-only";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import bcrypt from "bcryptjs";
import { Server as SshServer, utils, type Connection, type SFTPWrapper, type Attributes } from "ssh2";
import { prisma } from "./prisma";
import { serverDir, uploadsRoot } from "./paths";

const { STATUS_CODE, flagsToString } = utils.sftp;

/**
 * Built-in SFTP server (ssh2). One login per game server:
 *   username = the server id, password = set with "Reset password" in the panel (bcrypt-hashed).
 * Each session is jailed to that server's folder; symlinks and ".." can never escape it.
 * Port: SFTP_PORT (default 2022). Disable with SFTP_ENABLED=false.
 */
export function sftpEnabled() {
  return process.env.SFTP_ENABLED !== "false";
}

export function sftpPublicInfo(nodeIp: string | null) {
  return {
    host: process.env.SFTP_PUBLIC_HOST || nodeIp || process.env.PUBLIC_IP || "your-server-ip",
    port: Number(process.env.SFTP_PUBLIC_PORT || process.env.SFTP_PORT || 2022),
  };
}

const g = globalThis as unknown as { __sftp?: SshServer; __sftpFails?: Map<string, { n: number; at: number }> };

function hostKey(): Buffer {
  // Kept inside UPLOADS_DATA_DIR (a persistent volume the entrypoint chowns to the app user),
  // so the fingerprint survives container re-creation. Older installs kept it one level up.
  const legacy = path.join(uploadsRoot(), "..", "sftp_host_ed25519");
  const file = process.env.SFTP_HOST_KEY_PATH || (fs.existsSync(legacy) ? legacy : path.join(uploadsRoot(), ".sftp", "host_ed25519"));
  if (fs.existsSync(file)) return fs.readFileSync(file);
  const { private: priv } = utils.generateKeyPairSync("ed25519");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, priv, { mode: 0o600 });
  return Buffer.from(priv);
}

function tooManyFailures(ip: string): boolean {
  const fails = (g.__sftpFails ??= new Map());
  const f = fails.get(ip);
  return !!f && f.n >= 10 && Date.now() - f.at < 10 * 60_000;
}
function noteFailure(ip: string) {
  const fails = (g.__sftpFails ??= new Map());
  const f = fails.get(ip);
  fails.set(ip, f && Date.now() - f.at < 10 * 60_000 ? { n: f.n + 1, at: Date.now() } : { n: 1, at: Date.now() });
}

function toAttrs(st: fs.Stats): Attributes {
  return { mode: st.mode, uid: 1000, gid: 1000, size: st.size, atime: Math.floor(st.atimeMs / 1000), mtime: Math.floor(st.mtimeMs / 1000) };
}

function longname(name: string, st: fs.Stats) {
  const type = st.isDirectory() ? "d" : "-";
  const perm = (st.mode & 0o777).toString(8).padStart(3, "0").split("").map((d) => {
    const n = Number(d);
    return `${n & 4 ? "r" : "-"}${n & 2 ? "w" : "-"}${n & 1 ? "x" : "-"}`;
  }).join("");
  const date = st.mtime.toISOString().slice(0, 16).replace("T", " ");
  return `${type}${perm} 1 mc mc ${String(st.size).padStart(10)} ${date} ${name}`;
}

/** Resolves a client path inside the jail; rejects anything that (after symlinks) points outside it. */
async function jail(root: string, p: string): Promise<string> {
  const realRoot = await fsp.realpath(root);
  const abs = path.resolve(realRoot, "." + path.posix.normalize("/" + (p || "/").replace(/\\/g, "/")));
  if (abs !== realRoot && !abs.startsWith(realRoot + path.sep)) throw new Error("outside jail");
  let probe = abs;
  // the target may not exist yet (upload / mkdir): validate the nearest existing ancestor
  for (;;) {
    try {
      const real = await fsp.realpath(probe);
      if (real !== realRoot && !real.startsWith(realRoot + path.sep)) throw new Error("outside jail");
      return abs;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
      const parent = path.dirname(probe);
      if (parent === probe) throw new Error("outside jail");
      probe = parent;
    }
  }
}

function virtualPath(root: string, abs: string) {
  const rel = path.relative(root, abs).split(path.sep).join("/");
  return "/" + (rel === "" ? "" : rel);
}

function serveSftp(sftp: SFTPWrapper, root: string) {
  type H = { kind: "file"; fd: number } | { kind: "dir"; abs: string; done: boolean };
  const handles = new Map<string, H>();
  let next = 0;
  const handle = (h: H) => {
    const b = Buffer.alloc(4);
    b.writeUInt32BE(next++);
    handles.set(b.toString("hex"), h);
    return b;
  };
  const get = (b: Buffer) => handles.get(b.toString("hex"));
  const fail = (id: number, err: unknown) => {
    const code = (err as NodeJS.ErrnoException)?.code;
    sftp.status(id, code === "ENOENT" ? STATUS_CODE.NO_SUCH_FILE : code === "EACCES" || (err as Error)?.message === "outside jail" ? STATUS_CODE.PERMISSION_DENIED : STATUS_CODE.FAILURE);
  };

  sftp
    .on("REALPATH", async (id, p) => {
      try {
        const abs = await jail(root, p);
        sftp.name(id, [{ filename: virtualPath(await fsp.realpath(root), abs), longname: "", attrs: {} as Attributes }]);
      } catch (err) {
        fail(id, err);
      }
    })
    .on("STAT", async (id, p) => {
      try {
        sftp.attrs(id, toAttrs(await fsp.stat(await jail(root, p))));
      } catch (err) {
        fail(id, err);
      }
    })
    .on("LSTAT", async (id, p) => {
      try {
        sftp.attrs(id, toAttrs(await fsp.lstat(await jail(root, p))));
      } catch (err) {
        fail(id, err);
      }
    })
    .on("FSTAT", (id, h) => {
      const x = get(h);
      if (!x || x.kind !== "file") return sftp.status(id, STATUS_CODE.FAILURE);
      fs.fstat(x.fd, (err, st) => (err ? fail(id, err) : sftp.attrs(id, toAttrs(st))));
    })
    .on("OPENDIR", async (id, p) => {
      try {
        const abs = await jail(root, p);
        if (!(await fsp.stat(abs)).isDirectory()) return sftp.status(id, STATUS_CODE.FAILURE);
        sftp.handle(id, handle({ kind: "dir", abs, done: false }));
      } catch (err) {
        fail(id, err);
      }
    })
    .on("READDIR", async (id, h) => {
      const x = get(h);
      if (!x || x.kind !== "dir") return sftp.status(id, STATUS_CODE.FAILURE);
      if (x.done) return sftp.status(id, STATUS_CODE.EOF);
      x.done = true;
      try {
        const names = await fsp.readdir(x.abs);
        const out = [];
        for (const name of names) {
          const st = await fsp.lstat(path.join(x.abs, name)).catch(() => null);
          if (st) out.push({ filename: name, longname: longname(name, st), attrs: toAttrs(st) });
        }
        sftp.name(id, out);
      } catch (err) {
        fail(id, err);
      }
    })
    .on("OPEN", async (id, p, flags) => {
      try {
        const abs = await jail(root, p);
        const mode = flagsToString(flags);
        if (!mode) return sftp.status(id, STATUS_CODE.OP_UNSUPPORTED);
        fs.open(abs, mode, 0o644, (err, fd) => (err ? fail(id, err) : sftp.handle(id, handle({ kind: "file", fd }))));
      } catch (err) {
        fail(id, err);
      }
    })
    .on("READ", (id, h, offset, length) => {
      const x = get(h);
      if (!x || x.kind !== "file") return sftp.status(id, STATUS_CODE.FAILURE);
      const buf = Buffer.alloc(Math.min(length, 256 * 1024));
      fs.read(x.fd, buf, 0, buf.length, offset, (err, n) => {
        if (err) return fail(id, err);
        if (n === 0) return sftp.status(id, STATUS_CODE.EOF);
        sftp.data(id, buf.subarray(0, n));
      });
    })
    .on("WRITE", (id, h, offset, data) => {
      const x = get(h);
      if (!x || x.kind !== "file") return sftp.status(id, STATUS_CODE.FAILURE);
      fs.write(x.fd, data, 0, data.length, offset, (err) => (err ? fail(id, err) : sftp.status(id, STATUS_CODE.OK)));
    })
    .on("CLOSE", (id, h) => {
      const x = get(h);
      handles.delete(h.toString("hex"));
      if (x?.kind === "file") fs.close(x.fd, () => sftp.status(id, STATUS_CODE.OK));
      else sftp.status(id, STATUS_CODE.OK);
    })
    .on("REMOVE", async (id, p) => {
      try {
        await fsp.unlink(await jail(root, p));
        sftp.status(id, STATUS_CODE.OK);
      } catch (err) {
        fail(id, err);
      }
    })
    .on("RMDIR", async (id, p) => {
      try {
        const abs = await jail(root, p);
        if (abs === (await fsp.realpath(root))) return sftp.status(id, STATUS_CODE.PERMISSION_DENIED);
        await fsp.rmdir(abs);
        sftp.status(id, STATUS_CODE.OK);
      } catch (err) {
        fail(id, err);
      }
    })
    .on("MKDIR", async (id, p) => {
      try {
        await fsp.mkdir(await jail(root, p));
        sftp.status(id, STATUS_CODE.OK);
      } catch (err) {
        fail(id, err);
      }
    })
    .on("RENAME", async (id, from, to) => {
      try {
        await fsp.rename(await jail(root, from), await jail(root, to));
        sftp.status(id, STATUS_CODE.OK);
      } catch (err) {
        fail(id, err);
      }
    })
    .on("SETSTAT", (id) => sftp.status(id, STATUS_CODE.OK))
    .on("FSETSTAT", (id) => sftp.status(id, STATUS_CODE.OK))
    .on("READLINK", (id) => sftp.status(id, STATUS_CODE.OP_UNSUPPORTED))
    .on("SYMLINK", (id) => sftp.status(id, STATUS_CODE.OP_UNSUPPORTED))
    .on("end", () => {
      for (const h of handles.values()) if (h.kind === "file") fs.close(h.fd, () => undefined);
      handles.clear();
    });
}

/** Starts the built-in SFTP server. Never throws: a broken SFTP setup must not take the panel down. */
export function startSftpServer() {
  if (!sftpEnabled() || g.__sftp) return;
  try {
    startSftpServerUnsafe();
  } catch (err) {
    console.error("[sftp] disabled — could not start:", err instanceof Error ? err.message : err);
  }
}

function startSftpServerUnsafe() {
  const port = Number(process.env.SFTP_PORT || 2022);
  const server = new SshServer({ hostKeys: [hostKey()], banner: "Minecraft server files — SFTP" }, (client: Connection, info) => {
    let root: string | null = null;
    const ip = info.ip;
    client
      .on("authentication", async (ctx) => {
        if (ctx.method !== "password") return ctx.reject(["password"]);
        if (tooManyFailures(ip)) return ctx.reject();
        const s = await prisma.server.findUnique({ where: { id: ctx.username } }).catch(() => null);
        const ok =
          !!s &&
          !!s.sftpPasswordHash &&
          (s.provisioner === "MOCK" || s.provisioner === "DOCKER") &&
          s.status !== "TERMINATED" &&
          (s.status !== "SUSPENDED" || s.billingState === "GRACE_PERIOD") &&
          (await bcrypt.compare(ctx.password, s.sftpPasswordHash));
        if (!ok || !s) {
          noteFailure(ip);
          return ctx.reject();
        }
        root = serverDir(s.id);
        await fsp.mkdir(root, { recursive: true });
        await prisma.serverActivity.create({ data: { serverId: s.id, action: "sftp.login", detail: `SFTP login from ${ip}` } }).catch(() => undefined);
        ctx.accept();
      })
      .on("ready", () => {
        client.on("session", (accept) => {
          const session = accept();
          session.on("sftp", (acceptSftp) => {
            if (!root) return;
            serveSftp(acceptSftp(), root);
          });
        });
      })
      .on("error", () => undefined);
  });
  server.on("error", (err: Error) => console.error("[sftp] server error:", err.message));
  server.listen(port, "0.0.0.0", () => console.info(`[sftp] listening on port ${port}`));
  g.__sftp = server;
}
