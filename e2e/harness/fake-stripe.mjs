// Minimal Stripe API: POST /v1/checkout/sessions -> { id, url }. The spec then POSTs the signed webhook itself.
import http from "node:http";
import crypto from "node:crypto";

export function startFakeStripe({ port = 18789, key = "sk_test_fake" } = {}) {
  const sessions = [];
  const json = (res, s, b) => (res.writeHead(s, { "Content-Type": "application/json" }), res.end(JSON.stringify(b)));
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    if (u.pathname === "/__test/sessions") return json(res, 200, sessions);
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      if (req.headers.authorization !== `Bearer ${key}`) return json(res, 401, { error: { message: "Invalid API Key provided" } });
      if (req.method === "POST" && u.pathname === "/v1/checkout/sessions") {
        const form = Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString()));
        const amount = Number(form["line_items[0][price_data][unit_amount]"]);
        if (!Number.isInteger(amount) || amount <= 0) return json(res, 400, { error: { message: "Invalid integer: unit_amount" } });
        const id = `cs_test_${crypto.randomBytes(12).toString("hex")}`;
        sessions.push({ id, amount, currency: form["line_items[0][price_data][currency]"], email: form.customer_email, userId: form["metadata[userId]"], form });
        return json(res, 200, { id, object: "checkout.session", url: `https://checkout.stripe.test/c/pay/${id}`, payment_status: "unpaid" });
      }
      json(res, 404, { error: { message: "Unrecognized request URL" } });
    });
  });
  return new Promise((r, j) => (server.once("error", j), server.listen(port, "127.0.0.1", () => r({ port, close: () => new Promise((x) => server.close(() => x())) }))));
}
