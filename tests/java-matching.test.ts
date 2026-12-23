import { describe, expect, it } from "vitest";
import { autoJavaVersion, checkJava, imageJava, minecraftJava, proxyMinJava, recommendedJava, velocityMinJava } from "@/lib/java";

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

  it("velocityMinJava follows Fill's per-line Java requirement", () => {
    const table: [string, number][] = [
      ["3.3.0-SNAPSHOT", 17], ["3.3.0", 17], ["3.4.0", 17], ["3.4.0-SNAPSHOT", 17], ["3.5.0", 21], ["3.5.1", 21],
      ["4.0.0", 25], ["4.4.1", 25], ["latest", 25], ["", 25], ["x;rm -rf", 25],
    ];
    for (const [v, j] of table) expect(velocityMinJava(v), v).toBe(j);
  });

  it("proxies: Velocity depends on its version, BungeeCord 8+; recommendations never go below 21", () => {
    expect(proxyMinJava("VELOCITY")).toBe(17);
    expect(proxyMinJava("VELOCITY", "4.4.1")).toBe(25);
    expect(proxyMinJava("BUNGEECORD", "latest")).toBe(8);
    expect(recommendedJava("3.4.0", "VELOCITY")).toBe(21);
    expect(recommendedJava("3.5.1", "VELOCITY")).toBe(21);
    expect(recommendedJava("4.4.1", "VELOCITY")).toBe(25);
    expect(recommendedJava("latest", "VELOCITY")).toBe(25);
    expect(recommendedJava("latest", "BUNGEECORD")).toBe(21);
    expect(checkJava(8, "3.4.0", "VELOCITY").level).toBe("block");
    expect(checkJava(17, "3.4.0", "VELOCITY").level).toBe("ok");
    expect(checkJava(8, "latest", "BUNGEECORD").level).toBe("ok");
  });

  it("checkJava blocks a Java too old for the chosen Velocity line", () => {
    const a = checkJava(21, "4.4.1", "VELOCITY");
    expect(a.level).toBe("block");
    expect(a.message).toMatch(/Velocity 4\.x needs at least Java 25/);
    expect(checkJava(17, "3.5.1", "VELOCITY").level).toBe("block");
    expect(checkJava(21, "3.5.1", "VELOCITY").level).toBe("ok");
    expect(checkJava(25, "4.4.1", "VELOCITY").level).toBe("ok");
    expect(checkJava(25, "3.4.0", "VELOCITY").level).toBe("ok");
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
    // proxies never use :latest: always an explicit tag
    expect(autoJavaVersion("latest", "VELOCITY")).toBe(25);
    expect(autoJavaVersion("3.4.0", "VELOCITY")).toBe(21);
    expect(autoJavaVersion("3.5.1", "VELOCITY")).toBe(21);
    expect(autoJavaVersion("4.4.1", "VELOCITY")).toBe(25);
    expect(autoJavaVersion("latest", "BUNGEECORD")).toBe(21);
  });
});
