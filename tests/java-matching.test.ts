import { describe, expect, it } from "vitest";
import { autoJavaVersion, checkJava, imageJava, minecraftJava, proxyMinJava, recommendedJava } from "@/lib/java";

describe("Java <-> Minecraft boundaries (Mojang javaVersion.majorVersion, verified live)", () => {
  it.each([
    ["1.8.9", 8], ["1.12.2", 8], ["1.16.5", 8],
    ["1.17", 17], ["1.17.1", 17], ["1.18.2", 17], ["1.19.4", 17], ["1.20.1", 17], ["1.20.4", 17],
    ["1.20.5", 21], ["1.20.6", 21], ["1.21", 21], ["1.21.11", 21],
    ["26.1", 25], ["26.4.1", 25], ["26.4.1-rc-4", 25], ["1.21.11-pre5", 21],
  ])("%s -> Java %i", (v, j) => expect(minecraftJava(v)).toBe(j));

  it("weekly snapshots follow the release line they belong to", () => {
    expect(minecraftJava("20w14a")).toBe(8);
    expect(minecraftJava("21w19a")).toBe(17);
    expect(minecraftJava("24w13a")).toBe(17);
    expect(minecraftJava("24w14a")).toBe(21);
    expect(minecraftJava("25w05a")).toBe(21);
    expect(minecraftJava("26w02a")).toBe(25);
  });

  it("old alpha/beta ids are Java 8, unknown ids default to 21", () => {
    expect(minecraftJava("b1.7.3")).toBe(8);
    expect(minecraftJava("a1.2.3")).toBe(8);
    expect(minecraftJava("rd-132211")).toBe(8);
    expect(minecraftJava("latest")).toBe(21);
  });

  it("proxies: Velocity needs 17+, BungeeCord 8+, both recommend 21", () => {
    expect(proxyMinJava("VELOCITY")).toBe(17);
    expect(proxyMinJava("BUNGEECORD")).toBe(8);
    expect(recommendedJava("latest", "VELOCITY")).toBe(21);
    expect(checkJava(8, "latest", "VELOCITY").level).toBe("block");
    expect(checkJava(17, "latest", "VELOCITY").level).toBe("ok");
    expect(checkJava(8, "latest", "BUNGEECORD").level).toBe("ok");
  });

  it("blocks Java too old, warns on old versions with new Java, accepts newer Java otherwise", () => {
    expect(checkJava(17, "1.21.11").level).toBe("block");
    expect(checkJava(21, "26.4.1").level).toBe("block");
    expect(checkJava(8, "1.17.1").level).toBe("block");
    expect(checkJava(21, "1.12.2").level).toBe("warn");
    expect(checkJava(25, "1.21.11").level).toBe("ok");
    expect(checkJava(21, "1.20.4").level).toBe("ok");
  });

  it("maps to the itzg image tags and leaves Java 21 on :latest", () => {
    expect([8, 11, 16, 17, 18, 21, 22, 25].map(imageJava)).toEqual([8, 17, 17, 17, 21, 21, 25, 25]);
    expect(autoJavaVersion("1.21.4", "PAPER")).toBeNull();
    expect(autoJavaVersion("1.20.4", "PAPER")).toBe(17);
    expect(autoJavaVersion("1.16.5", "PAPER")).toBe(8);
    expect(autoJavaVersion("26.4.1", "PAPER")).toBe(25);
    expect(autoJavaVersion("latest", "VELOCITY")).toBeNull();
  });
});
