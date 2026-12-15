// Minimal SkipCash API: POST /api/v1/payments (create) and GET /api/v1/payments/:id (status).
// Payments report PAID (statusId 2), so the app's defence-in-depth status check agrees with the signed webhook the spec sends.
import http from "node:http";
import crypto from "node:crypto";

export function startFakeSkipCash({ port = 18790 } = {}) {
  const payments = new Map();
  const json = (res, s, b) => (res.writeHead(s, { "Content-Type": "application/json" }), res.end(JSON.stringify(b)));
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    if (u.pathname === "/__test/payments") return json(res, 200, [...payments.values()]);
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      let m;
      if (req.method === "POST" && u.pathname === "/api/v1/payments") {
        let body;
        try {
          body = JSON.parse(Buffer.concat(chunks).toString());
        } catch {
          return json(res, 400, { returnCode: 400, errorMessage: "Invalid JSON" });
        }
        if (!req.headers.authorization || !body.Uid || !body.KeyId || !/^\d+\.\d{2}$/.test(String(body.Amount))) return json(res, 400, { returnCode: 400, errorMessage: "Invalid request" });
        const id = crypto.randomUUID();
        payments.set(id, { id, amount: body.Amount, statusId: 2, body });
        return json(res, 200, { returnCode: 200, resultObj: { id, payUrl: `https://pay.skipcash.test/${id}`, statusId: 0 } });
      }
      if (req.method === "GET" && (m = /^\/api\/v1\/payments\/([\w-]+)$/.exec(u.pathname))) {
        const p = payments.get(m[1]);
        if (!p) return json(res, 404, { returnCode: 404, errorMessage: "Payment not found" });
        return json(res, 200, { returnCode: 200, resultObj: { id: p.id, statusId: p.statusId, amount: p.amount } });
      }
      json(res, 404, { returnCode: 404, errorMessage: "Not found" });
    });
  });
  return new Promise((r, j) => (server.once("error", j), server.listen(port, "127.0.0.1", () => r({ port, close: () => new Promise((x) => server.close(() => x())) }))));
}
