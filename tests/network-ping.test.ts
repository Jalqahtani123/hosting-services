import { describe, expect, it } from "vitest";
import net from "node:net";
import { buildHandshake, buildStatusRequest, encodeString, encodeVarInt, framePacket, parseStatusJson, readVarInt, tryParseStatusFrame } from "@/lib/network-ping-core";
import { pingMinecraft } from "@/lib/network-ping";

describe("VarInt", () => {
  it("encodes known values", () => {
    expect([...encodeVarInt(0)]).toEqual([0]);
    expect([...encodeVarInt(127)]).toEqual([0x7f]);
    expect([...encodeVarInt(128)]).toEqual([0x80, 0x01]);
    expect([...encodeVarInt(767)]).toEqual([0xff, 0x05]);
    expect([...encodeVarInt(25565)]).toEqual([0xdd, 0xc7, 0x01]);
  });
  it("round-trips and reports incomplete input", () => {
    for (const n of [0, 1, 127, 128, 300, 767, 25565, 2097151]) expect(readVarInt(encodeVarInt(n))).toEqual({ value: n, size: encodeVarInt(n).length });
    expect(readVarInt(Buffer.from([0x80]))).toBeNull();
  });
});

describe("packets", () => {
  it("builds the handshake bytes", () => {
    const hs = buildHandshake("mc.test", 25565);
    // length, id 0, protocol 767, string(7) "mc.test", port 25565 BE, next state 1
    const expected = Buffer.concat([Buffer.from([0x00]), encodeVarInt(767), Buffer.from([7]), Buffer.from("mc.test"), Buffer.from([0x63, 0xdd]), Buffer.from([0x01])]);
    expect(hs.equals(framePacket(expected))).toBe(true);
    expect(hs[0]).toBe(expected.length);
  });
  it("builds the status request", () => {
    expect([...buildStatusRequest()]).toEqual([1, 0]);
  });
  it("parses a status frame, waiting for the full packet", () => {
    const json = JSON.stringify({ version: { name: "Paper 1.21.4", protocol: 769 }, players: { online: 12, max: 100 }, description: { text: "Hi ", extra: [{ text: "there" }] } });
    const frame = framePacket(Buffer.concat([encodeVarInt(0), encodeString(json)]));
    expect(tryParseStatusFrame(frame.subarray(0, frame.length - 3))).toBeNull();
    expect(tryParseStatusFrame(frame)).toBe(json);
    expect(parseStatusJson(json)).toEqual({ online: 12, max: 100, version: "Paper 1.21.4", description: "Hi there" });
  });
  it("tolerates odd JSON", () => {
    expect(parseStatusJson('{"description":"§aGreen","players":{"online":"x"}}')).toEqual({ online: 0, max: 0, version: "", description: "Green" });
  });
});

describe("pingMinecraft", () => {
  it("talks to an in-test server", async () => {
    const received: Buffer[] = [];
    const server = net.createServer((sock) => {
      sock.on("data", (d) => {
        received.push(d);
        if (Buffer.concat(received).includes(buildStatusRequest())) {
          const json = JSON.stringify({ version: { name: "Test 1.21" }, players: { online: 7, max: 50 }, description: "Test" });
          sock.write(framePacket(Buffer.concat([encodeVarInt(0), encodeString(json)])));
        }
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as net.AddressInfo).port;
    const res = await pingMinecraft("127.0.0.1", port, 1500);
    server.close();
    expect(res).toEqual({ online: 7, max: 50, version: "Test 1.21", description: "Test" });
  });
  it("returns null for a closed port", async () => {
    const server = net.createServer();
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as net.AddressInfo).port;
    await new Promise<void>((r) => server.close(() => r()));
    expect(await pingMinecraft("127.0.0.1", port, 500)).toBeNull();
  });
});
