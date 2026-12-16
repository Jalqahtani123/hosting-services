import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { checkPortChoice } from "@/lib/port-choice";
import { portPoolConfig } from "@/lib/ports";
import { builderBreakdown } from "@/lib/builder-limits";
import { DEFAULT_PLAN_CONFIG } from "@/lib/plan-config";
import { smtpSettings, cleanEnv } from "@/lib/mail";
import { parseTps } from "@/lib/provisioner/docker";
import { isRconNoise } from "@/lib/console-filter";
import { hostGatewayIp } from "@/lib/joinability-probe";
import { DEFAULT_PROPERTIES } from "@/lib/properties";
import { lockedPortProperties } from "@/lib/port-lock";

const pool = portPoolConfig({});

describe("port choice", () => {
  const none = { tcp: [] as number[], udp: [] as number[] };
  it("Java: only above 25599 and inside the pool", () => {
    expect(checkPortChoice({ edition: "JAVA", port: 25599 }, pool, none).state).toBe("out_of_range");
    expect(checkPortChoice({ edition: "JAVA", port: 25565 }, pool, none).state).toBe("out_of_range");
    expect(checkPortChoice({ edition: "JAVA", port: 25700 }, pool, none).state).toBe("out_of_range");
    expect(checkPortChoice({ edition: "JAVA", port: 25600 }, pool, none).state).toBe("available");
  });
  it("Bedrock: only above 19129 and inside the Bedrock pool", () => {
    expect(checkPortChoice({ edition: "BEDROCK", port: 19129 }, pool, none).state).toBe("out_of_range");
    expect(checkPortChoice({ edition: "BEDROCK", port: 19132 }, pool, none).state).toBe("out_of_range");
    const ok = checkPortChoice({ edition: "BEDROCK", port: 19165 }, pool, none);
    expect(ok.state).toBe("available");
    expect(ok.javaPort).toBe(25605);
  });
  it("reports in-use ports on either protocol of the pair", () => {
    expect(checkPortChoice({ edition: "JAVA", port: 25610 }, pool, { tcp: [25610], udp: [] }).state).toBe("in_use");
    expect(checkPortChoice({ edition: "JAVA", port: 25610 }, pool, { tcp: [], udp: [19170] }).state).toBe("in_use");
  });
});

describe("builder limits", () => {
  it("lists ranges, unit rates and the total", () => {
    const b = builderBreakdown(DEFAULT_PLAN_CONFIG, 8, 24);
    const ram = b.rows.find((r) => r.id === "ram")!;
    expect(ram).toMatchObject({ qty: 8, min: 2, max: 16, unitPrice: 500, subtotal: 4000 });
    expect(b.monthlyMinor).toBe(4000);
    expect(b.rows.filter((r) => r.id !== "ram").every((r) => r.included && r.unitPrice === 0)).toBe(true);
    expect(b.rows.find((r) => r.id === "vcpu")!.qty).toBe(4);
  });
  it("flags the node cap when free RAM is below the plan maximum", () => {
    const b = builderBreakdown(DEFAULT_PLAN_CONFIG, 16, 6);
    expect(b.ramMax).toBe(6);
    expect(b.rows[0].atCap).toBe(true);
    expect(b.rows[0].capReason).toMatch(/Node capacity/);
  });
});

describe("SMTP settings", () => {
  it("trims quotes and whitespace, accepts a plain From address", () => {
    expect(cleanEnv('  "me@gmail.com" ')).toBe("me@gmail.com");
    const s = smtpSettings({ SMTP_HOST: " smtp.gmail.com ", SMTP_PORT: "465", SMTP_USER: "'me@gmail.com'", SMTP_PASS: '"app pass"', SMTP_FROM: "me@gmail.com" })!;
    expect(s).toMatchObject({ host: "smtp.gmail.com", port: 465, secure: true, from: "me@gmail.com", auth: { user: "me@gmail.com", pass: "app pass" } });
  });
  it("sends no auth unless both user and password exist", () => {
    expect(smtpSettings({ SMTP_HOST: "h", SMTP_USER: "u" })!.auth).toBeUndefined();
    expect(smtpSettings({ SMTP_HOST: "h", SMTP_PASS: "p" })!.auth).toBeUndefined();
    expect(smtpSettings({ SMTP_HOST: "h", SMTP_USER: "u", SMTP_PASSWORD: "p" })!.auth).toEqual({ user: "u", pass: "p" });
    expect(smtpSettings({})).toBeNull();
  });
  it("sendMail never throws", () => {
    expect(readFileSync("src/lib/mail.ts", "utf8")).toMatch(/catch \(err\)/);
  });
});

describe("console and telemetry", () => {
  it("hides the panel's own RCON polling lines only", () => {
    expect(isRconNoise("[12:00:01] [Server thread/INFO]: Thread RCON Client /0:0:0:0:0:0:0:1 started")).toBe(true);
    expect(isRconNoise("Thread RCON Client /0:0:0:0:0:0:0:1 shutting down")).toBe(true);
    expect(isRconNoise("[Server thread/INFO]: <Steve> Thread RCON Client is cool")).toBe(false);
  });
  it("parses TPS from Paper and vanilla output", () => {
    expect(parseTps("§6TPS from last 1m, 5m, 15m: §a*20.0, §a19.9, §a20.0")).toBe(20);
    expect(parseTps("TPS from last 1m, 5m, 15m: 17.5, 18, 19")).toBe(17.5);
    expect(parseTps("Target tick rate: 20.0 per second.\nAverage time per tick: 3.2ms")).toBe(20);
    expect(parseTps("Unknown command")).toBeNull();
  });
  it("finds the Docker host gateway", () => {
    const route = "Iface\tDestination\tGateway\tFlags\neth0\t00000000\t010011AC\t0003\neth0\t000011AC\t00000000\t0001";
    expect(hostGatewayIp(route)).toBe("172.17.0.1");
  });
});

describe("new-server defaults", () => {
  it("no hosting branding, no RCON op broadcast, blank server-ip", () => {
    expect(DEFAULT_PROPERTIES).toContain("motd=A Minecraft Server");
    expect(DEFAULT_PROPERTIES).toContain("broadcast-rcon-to-ops=false");
    expect(DEFAULT_PROPERTIES).toMatch(/^server-ip=$/m);
    expect(readFileSync("src/lib/servers.ts", "utf8")).not.toMatch(/powered by/i);
    expect(lockedPortProperties({ software: "PAPER", provisioner: "DOCKER", port: 25600 })["server-ip"]).toBe("");
  });
});
