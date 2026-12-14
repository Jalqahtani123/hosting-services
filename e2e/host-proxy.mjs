// Test-only proxy for e2e/redirect-hosts.spec.ts. The browser believes it talks to:
//   http://192.168.100.236:3084   — LAN access through ZimaOS's 3084:3000 port mapping (no proxy headers)
//   https://servers.driftpvp.fun  — Cloudflare Tunnel (TLS terminated here, X-Forwarded-Proto: https)
// Both are forwarded to the app on 127.0.0.1:$E2E_APP_PORT (default 3000, like inside the container),
// so leaking Next's internal origin shows up as localhost:3000 / 0.0.0.0:3000.
import http from "node:http";
import https from "node:https";
import net from "node:net";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), ".certs");
const APP = { host: "127.0.0.1", port: Number(process.env.E2E_APP_PORT || 3000) };
const PROXY_PORT = Number(process.env.E2E_PROXY_PORT || 8899);
const TLS_PORT = PROXY_PORT + 1;
export const LAN_HOST = "192.168.100.236:3084";
export const TUNNEL_HOST = "servers.driftpvp.fun";

// throwaway self-signed certificate for the fake tunnel hostname (the browser ignores HTTPS errors)
if (!fs.existsSync(path.join(dir, "cert.pem"))) {
  fs.mkdirSync(dir, { recursive: true });
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "30", "-subj", `/CN=${TUNNEL_HOST}`, "-addext", `subjectAltName=DNS:${TUNNEL_HOST}`, "-keyout", path.join(dir, "key.pem"), "-out", path.join(dir, "cert.pem")], { stdio: "ignore" });
}

function forward(req, res, host, tunnel) {
  const headers = { ...req.headers, host };
  delete headers["proxy-connection"];
  if (tunnel) Object.assign(headers, { "x-forwarded-proto": "https", "x-forwarded-for": "203.0.113.7", "cf-connecting-ip": "203.0.113.7" });
  const u = req.url.startsWith("http") ? new URL(req.url) : null;
  const up = http.request({ ...APP, method: req.method, path: u ? u.pathname + u.search : req.url, headers }, (r) => {
    res.writeHead(r.statusCode ?? 502, r.headers);
    r.pipe(res);
  });
  up.on("error", (e) => {
    res.writeHead(502);
    res.end(String(e));
  });
  req.pipe(up);
}

const proxy = http.createServer((req, res) => {
  const u = new URL(req.url);
  if (u.host === LAN_HOST || u.hostname === TUNNEL_HOST) return forward(req, res, u.host, false);
  if (u.pathname === "/__health") return res.end("ok");
  res.writeHead(403);
  res.end(`blocked by test proxy: ${u.host}`);
});
proxy.on("connect", (req, sock, head) => {
  if (req.url !== `${TUNNEL_HOST}:443`) return sock.end("HTTP/1.1 403 Forbidden\r\n\r\n");
  const up = net.connect(TLS_PORT, "127.0.0.1", () => {
    sock.write("HTTP/1.1 200 Connection Established\r\n\r\n");
    up.write(head);
    up.pipe(sock);
    sock.pipe(up);
  });
  up.on("error", () => sock.destroy());
  sock.on("error", () => up.destroy());
});
https
  .createServer({ key: fs.readFileSync(path.join(dir, "key.pem")), cert: fs.readFileSync(path.join(dir, "cert.pem")) }, (req, res) => forward(req, res, TUNNEL_HOST, true))
  .listen(TLS_PORT, "127.0.0.1");
// plain GET on the proxy port answers health checks from Playwright's webServer
proxy.listen(PROXY_PORT, "127.0.0.1", () => console.log(`[host-proxy] :${PROXY_PORT} → app :${APP.port}`));
