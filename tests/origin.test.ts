import { describe, expect, it } from "vitest";
import { absoluteUrl, configuredOrigin, getRequestOrigin, originFromHeaders } from "@/lib/origin";

const h = (o: Record<string, string>) => new Headers(o);

describe("getRequestOrigin", () => {
  it("uses the Cloudflare Tunnel's forwarded proto + host", () => {
    expect(getRequestOrigin(h({ host: "localhost:3000", "x-forwarded-host": "servers.driftpvp.fun", "x-forwarded-proto": "https" }), {})).toBe("https://servers.driftpvp.fun");
    expect(getRequestOrigin(h({ host: "servers.driftpvp.fun", "x-forwarded-proto": "https" }), {})).toBe("https://servers.driftpvp.fun");
  });
  it("uses the LAN host:port and plain http when no proxy header is present", () => {
    expect(getRequestOrigin(h({ host: "192.168.100.236:3084" }), {})).toBe("http://192.168.100.236:3084");
    expect(getRequestOrigin(h({ host: "192.168.100.236:3084", "x-forwarded-proto": "http" }), {})).toBe("http://192.168.100.236:3084");
  });
  it("defaults to https for the configured https public host when no proto header is sent", () => {
    const env = { AUTH_URL: "https://servers.driftpvp.fun" };
    expect(getRequestOrigin(h({ host: "servers.driftpvp.fun" }), env)).toBe("https://servers.driftpvp.fun");
    expect(getRequestOrigin(h({ host: "192.168.100.236:3084" }), env)).toBe("http://192.168.100.236:3084");
    expect(getRequestOrigin(h({ host: "servers.driftpvp.fun", "x-forwarded-proto": "http" }), env)).toBe("http://servers.driftpvp.fun");
    expect(getRequestOrigin(h({ host: "localhost:3000", "x-forwarded-host": "192.168.100.236:3084" }), env)).toBe("http://192.168.100.236:3084");
  });
  it("never redirects to a loopback/container origin when a public URL is configured", () => {
    const env = { AUTH_PUBLIC_URL: "https://servers.driftpvp.fun" };
    expect(getRequestOrigin(h({ host: "localhost:3000" }), env)).toBe("https://servers.driftpvp.fun");
    expect(getRequestOrigin(h({ host: "127.0.0.1:3084" }), env)).toBe("https://servers.driftpvp.fun");
    expect(getRequestOrigin(h({ host: "0.0.0.0:3000" }), env)).toBe("https://servers.driftpvp.fun");
    expect(getRequestOrigin(h({ host: "192.168.100.236:3084" }), env)).toBe("http://192.168.100.236:3084");
    // local development (public URL itself on loopback) keeps the request's own host
    expect(getRequestOrigin(h({ host: "localhost:3000" }), { AUTH_PUBLIC_URL: "http://localhost:3080" })).toBe("http://localhost:3000");
  });
  it("takes the first value of comma-separated proxy chains", () => {
    expect(getRequestOrigin(h({ "x-forwarded-host": "servers.driftpvp.fun, 10.0.0.5:3000", "x-forwarded-proto": "https,http" }), {})).toBe("https://servers.driftpvp.fun");
  });
  it("prefers request headers over AUTH_URL, and AUTH_URL over nothing", () => {
    const env = { AUTH_URL: "https://servers.driftpvp.fun/" };
    expect(getRequestOrigin(h({ host: "192.168.100.236:3084" }), env)).toBe("http://192.168.100.236:3084");
    expect(getRequestOrigin(null, env)).toBe("https://servers.driftpvp.fun");
    expect(getRequestOrigin(h({}), { AUTH_PUBLIC_URL: "http://192.168.100.236:3084" })).toBe("http://192.168.100.236:3084");
    expect(getRequestOrigin(undefined, {})).toBe("");
  });
  it("rejects junk / injected hosts and odd protocols", () => {
    expect(originFromHeaders(h({ host: "evil.com/path" }))).toBeNull();
    expect(originFromHeaders(h({ host: "a b" }))).toBeNull();
    expect(originFromHeaders(h({ host: "user@evil.com" }))).toBeNull();
    expect(getRequestOrigin(h({ host: "x.com", "x-forwarded-proto": "javascript" }), {})).toBe("http://x.com");
    expect(originFromHeaders(h({ host: "[::1]:3084" }))).toBe("http://[::1]:3084");
    expect(configuredOrigin({ AUTH_URL: "not a url", APP_URL: "https://ok.example/x" })).toBe("https://ok.example");
  });
  it("builds absolute redirect targets on the request's host", () => {
    expect(absoluteUrl("/login?error=revoked", h({ host: "192.168.100.236:3084" })).href).toBe("http://192.168.100.236:3084/login?error=revoked");
  });
});
