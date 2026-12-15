// Minimal Minecraft Java Server List Ping responder (handshake + status request + ping/pong).
// Mirrors the client in src/lib/network-ping-core.ts. max-players and MOTD are read from <dir>/server.properties on
// every ping, so a changed properties file is visible to the app's probe immediately.
import net from "node:net";
import fs from "node:fs";
import path from "node:path";

function varInt(value) {
  let v = value >>> 0;
  const out = [];
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v !== 0) b |= 0x80;
    out.push(b);
  } while (v !== 0);
  return Buffer.from(out);
}

function readVarInt(buf, offset = 0) {
  let value = 0;
  for (let i = 0; i < 5; i++) {
    if (offset + i >= buf.length) return null;
    const b = buf[offset + i];
    value |= (b & 0x7f) << (7 * i);
    if ((b & 0x80) === 0) return { value: value | 0, size: i + 1 };
  }
  throw new Error("VarInt too long");
}

const frame = (body) => Buffer.concat([varInt(body.length), body]);

export function readProperties(dir) {
  const props = {};
  try {
    for (const line of fs.readFileSync(path.join(dir, "server.properties"), "utf8").split(/\r?\n/)) {
      const m = /^\s*([^#=\s][^=]*?)\s*=(.*)$/.exec(line);
      if (m) props[m[1]] = m[2];
    }
  } catch {
    /* no file yet */
  }
  return props;
}

export function statusJson(dir, version = "1.21.11") {
  const props = readProperties(dir);
  const max = Number(props["max-players"] ?? 20);
  return JSON.stringify({
    version: { name: version, protocol: 767 },
    players: { max: Number.isFinite(max) ? max : 20, online: 0 },
    description: { text: props.motd ?? "A Minecraft Server" },
  });
}

/** Starts a listener on 127.0.0.1:port. Resolves { close() } once listening; rejects with the listen error (EADDRINUSE). */
export function startMinecraftPing({ port, dir, version, host = "127.0.0.1" }) {
  const sockets = new Set();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => socket.destroy());
    let buf = Buffer.alloc(0);
    socket.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        const len = readVarInt(buf, 0);
        if (!len || buf.length < len.size + len.value) return;
        const body = buf.subarray(len.size, len.size + len.value);
        buf = buf.subarray(len.size + len.value);
        const id = readVarInt(body, 0);
        if (!id) return;
        if (id.value === 0x00 && body.length === id.size) {
          // status request (empty body); the handshake has a body
          const json = Buffer.from(statusJson(dir, version), "utf8");
          socket.write(frame(Buffer.concat([varInt(0x00), varInt(json.length), json])));
        } else if (id.value === 0x01) {
          socket.write(frame(body)); // ping -> pong echoes the payload
        }
      }
    });
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () =>
      resolve({
        close: () =>
          new Promise((r) => {
            for (const s of sockets) s.destroy();
            server.close(() => r());
          }),
      }),
    );
  });
}
