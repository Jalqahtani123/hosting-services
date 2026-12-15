// SMTP sink (no auth / TLS) that stores each message; GET /__test/mail on the side HTTP port returns them.
import net from "node:net";
import http from "node:http";

export function startFakeSmtp({ port = 12525, httpPort = 12526 } = {}) {
  const mail = [];
  const sockets = new Set();
  const smtp = net.createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => socket.destroy());
    let from = "";
    let rcpt = [];
    let inData = false;
    let data = "";
    let buf = "";
    const w = (s) => socket.write(s + "\r\n");
    w("220 fake-smtp ESMTP ready");
    socket.on("data", (d) => {
      buf += d.toString("utf8");
      for (;;) {
        if (inData) {
          const end = buf.indexOf("\r\n.\r\n");
          if (end < 0) return;
          data = buf.slice(0, end);
          buf = buf.slice(end + 5);
          inData = false;
          mail.push(parse(from, rcpt, data));
          rcpt = [];
          w("250 2.0.0 queued");
          continue;
        }
        const nl = buf.indexOf("\r\n");
        if (nl < 0) return;
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 2);
        const cmd = line.slice(0, 4).toUpperCase();
        if (cmd === "EHLO") {
          socket.write("250-fake-smtp\r\n250-8BITMIME\r\n250 SIZE 10485760\r\n");
        } else if (cmd === "HELO") w("250 fake-smtp");
        else if (cmd === "MAIL") {
          from = /<([^>]*)>/.exec(line)?.[1] ?? "";
          w("250 OK");
        } else if (cmd === "RCPT") {
          rcpt.push(/<([^>]*)>/.exec(line)?.[1] ?? "");
          w("250 OK");
        } else if (cmd === "DATA") {
          inData = true;
          data = "";
          w("354 End data with <CR><LF>.<CR><LF>");
        } else if (cmd === "RSET") w("250 OK");
        else if (cmd === "NOOP") w("250 OK");
        else if (cmd === "QUIT") {
          w("221 Bye");
          socket.end();
          return;
        } else w("502 command not implemented");
      }
    });
  });

  function decodeQp(s) {
    return s.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
  }
  function parse(from, rcpt, raw) {
    const idx = raw.indexOf("\r\n\r\n");
    const head = idx >= 0 ? raw.slice(0, idx) : raw;
    let body = idx >= 0 ? raw.slice(idx + 4) : "";
    const headers = {};
    for (const l of head.replace(/\r\n[ \t]+/g, " ").split("\r\n")) {
      const k = l.indexOf(":");
      if (k > 0) headers[l.slice(0, k).toLowerCase()] = l.slice(k + 1).trim();
    }
    if (/quoted-printable/i.test(headers["content-transfer-encoding"] ?? "")) {
      // utf8 bytes were escaped as =XX: decode as bytes
      body = Buffer.from(body.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))), "latin1").toString("utf8");
    } else if (/base64/i.test(headers["content-transfer-encoding"] ?? "")) body = Buffer.from(body.replace(/\s+/g, ""), "base64").toString("utf8");
    return { from, to: rcpt, subject: headers.subject ?? "", headers, text: body.replace(/\r\n/g, "\n"), receivedAt: new Date().toISOString() };
  }

  const api = http.createServer((req, res) => {
    if (req.url?.startsWith("/__test/reset")) mail.length = 0;
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(req.url?.startsWith("/__test/mail") ? mail : { ok: true }));
  });
  return Promise.all([
    new Promise((r, j) => (smtp.once("error", j), smtp.listen(port, "127.0.0.1", r))),
    new Promise((r, j) => (api.once("error", j), api.listen(httpPort, "127.0.0.1", r))),
  ]).then(() => ({
    port,
    httpPort,
    close: async () => {
      for (const s of sockets) s.destroy();
      await Promise.all([new Promise((r) => smtp.close(() => r())), new Promise((r) => api.close(() => r()))]);
    },
  }));
}
