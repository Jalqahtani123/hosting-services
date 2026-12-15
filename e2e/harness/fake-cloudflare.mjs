// Cloudflare DNS API stand-in: /zones/:zone/dns_records (list/create/PUT/PATCH/DELETE). Validates the records the panel
// must send (A: unproxied, TTL 60; SRV: data{priority,weight,port,target}) and answers Cloudflare-style error JSON.
import http from "node:http";
import crypto from "node:crypto";

export function startFakeCloudflare({ port = 18787, zone = "testzone", token = "test" } = {}) {
  /** @type {Map<string, any>} */
  const records = new Map();
  const log = [];
  const send = (res, status, body) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };
  const err = (res, status, code, message) => send(res, status, { success: false, errors: [{ code, message }], messages: [], result: null });
  const ok = (res, result, extra = {}) => send(res, 200, { success: true, errors: [], messages: [], result, ...extra });

  function validate(b, partial) {
    const type = b.type;
    if (!partial) {
      if (!["A", "SRV", "TXT", "CNAME", "AAAA"].includes(type)) return [1004, `DNS Validation Error: invalid type ${type}`];
      if (typeof b.name !== "string" || !b.name) return [1004, "DNS Validation Error: missing name"];
    }
    if (type === "A") {
      if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(b.content ?? "")) return [9005, "Content for A record is invalid. Must be a valid IPv4 address"];
      if (b.proxied !== false) return [9004, "Game DNS records must be unproxied (proxied=false)"];
      if (b.ttl !== 60) return [9003, "Game DNS records must use TTL 60"];
    }
    if (type === "SRV") {
      const d = b.data;
      if (!d || typeof d !== "object") return [9005, "SRV record requires a data object"];
      for (const k of ["priority", "weight", "port"]) if (!Number.isInteger(d[k]) || d[k] < 0 || d[k] > 65535) return [9005, `SRV data.${k} is invalid`];
      if (typeof d.target !== "string" || !d.target) return [9005, "SRV data.target is invalid"];
      if (b.ttl !== 60) return [9003, "Game DNS records must use TTL 60"];
    }
    return null;
  }

  const server = http.createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    if (u.pathname === "/__test/records") return send(res, 200, [...records.values()]);
    if (u.pathname === "/__test/log") return send(res, 200, log);
    if (u.pathname === "/__test/reset") {
      records.clear();
      log.length = 0;
      return send(res, 200, { ok: true });
    }
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const m = new RegExp(`^/zones/${zone}(/dns_records(?:/([\\w-]+))?)?$`).exec(u.pathname);
      if (!m) return err(res, 404, 7003, "Could not route to " + u.pathname + ", perhaps your object identifier is invalid?");
      if (req.headers.authorization !== `Bearer ${token}`) return err(res, 403, 10000, "Authentication error");
      let body = {};
      if (chunks.length) {
        try {
          body = JSON.parse(Buffer.concat(chunks).toString());
        } catch {
          return err(res, 400, 9207, "Request body is invalid.");
        }
      }
      log.push({ method: req.method, path: u.pathname + u.search, body });
      const id = m[2];
      if (!m[1]) return ok(res, { id: zone, name: "driftpvp.fun", status: "active" });
      if (!id) {
        if (req.method === "GET") {
          let list = [...records.values()];
          const type = u.searchParams.get("type");
          const name = u.searchParams.get("name");
          if (type) list = list.filter((r) => r.type === type);
          if (name) list = list.filter((r) => r.name === name.toLowerCase());
          const per = Number(u.searchParams.get("per_page") || 100);
          const page = Number(u.searchParams.get("page") || 1);
          return ok(res, list.slice((page - 1) * per, page * per), { result_info: { page, per_page: per, count: list.length, total_count: list.length } });
        }
        if (req.method === "POST") {
          const bad = validate(body, false);
          if (bad) return err(res, 400, bad[0], bad[1]);
          const name = body.name.toLowerCase();
          if ([...records.values()].some((r) => r.type === body.type && r.name === name)) return err(res, 400, 81058, "An identical record already exists.");
          const rec = { id: crypto.randomBytes(16).toString("hex"), ...body, name, proxied: body.proxied ?? false, created_on: new Date().toISOString() };
          records.set(rec.id, rec);
          return ok(res, rec);
        }
        return err(res, 405, 10000, "Method not allowed");
      }
      const cur = records.get(id);
      if (!cur) return err(res, 404, 81044, "Record does not exist.");
      if (req.method === "GET") return ok(res, cur);
      if (req.method === "DELETE") {
        records.delete(id);
        return ok(res, { id });
      }
      if (req.method === "PUT" || req.method === "PATCH") {
        const merged = req.method === "PUT" ? { ...body } : { ...cur, ...body };
        if (req.method === "PUT") merged.type = merged.type ?? cur.type;
        const bad = validate(merged, false);
        if (bad) return err(res, 400, bad[0], bad[1]);
        const rec = { ...cur, ...merged, id, name: merged.name.toLowerCase(), modified_on: new Date().toISOString() };
        records.set(id, rec);
        return ok(res, rec);
      }
      return err(res, 405, 10000, "Method not allowed");
    });
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve({ port, close: () => new Promise((r) => server.close(() => r())), records }));
  });
}
