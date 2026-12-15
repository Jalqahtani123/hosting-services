// Discord REST stand-in: POST /users/@me/channels and POST /channels/:id/messages; GET /__test/dms lists the DMs sent.
import http from "node:http";

export function startFakeDiscord({ port = 18788, token = "test" } = {}) {
  const channels = new Map(); // channelId -> recipientId
  const dms = [];
  let seq = 1000;
  const json = (res, status, b) => (res.writeHead(status, { "Content-Type": "application/json" }), res.end(JSON.stringify(b)));
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    if (u.pathname === "/__test/dms") return json(res, 200, dms);
    if (u.pathname === "/__test/reset") return (channels.clear(), (dms.length = 0), json(res, 200, { ok: true }));
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      let body = {};
      try {
        body = JSON.parse(Buffer.concat(chunks).toString() || "{}");
      } catch {
        return json(res, 400, { code: 50109, message: "The request body contains invalid JSON." });
      }
      const path = u.pathname.replace(/^\/api\/v\d+/, "");
      if (req.headers.authorization !== `Bot ${token}`) return json(res, 401, { code: 0, message: "401: Unauthorized" });
      if (req.method === "POST" && path === "/users/@me/channels") {
        if (!/^\d{5,25}$/.test(String(body.recipient_id ?? ""))) return json(res, 400, { code: 50035, message: "Invalid Form Body", errors: { recipient_id: { _errors: [{ code: "NUMBER_TYPE_COERCE", message: "Value is not snowflake." }] } } });
        const id = String(++seq);
        channels.set(id, body.recipient_id);
        return json(res, 200, { id, type: 1, recipients: [{ id: body.recipient_id }] });
      }
      let m;
      if (req.method === "POST" && (m = /^\/channels\/(\d+)\/messages$/.exec(path))) {
        if (!channels.has(m[1])) return json(res, 404, { code: 10003, message: "Unknown Channel" });
        if (typeof body.content !== "string" || !body.content || body.content.length > 2000) return json(res, 400, { code: 50006, message: "Cannot send an empty message" });
        const msg = { id: String(++seq), channelId: m[1], recipientId: channels.get(m[1]), content: body.content, at: new Date().toISOString() };
        dms.push(msg);
        return json(res, 200, { id: msg.id, channel_id: m[1], content: body.content });
      }
      json(res, 404, { code: 0, message: "404: Not Found" });
    });
  });
  return new Promise((r, j) => (server.once("error", j), server.listen(port, "127.0.0.1", () => r({ port, close: () => new Promise((x) => server.close(() => x())) }))));
}
