import { describe, expect, it } from "vitest";
import { checkUploadName, describeUploadFailure } from "@/lib/upload-rules";

describe("describeUploadFailure never throws on a proxy HTML page", () => {
  it("uses the server's JSON message when there is one", () => {
    expect(describeUploadFailure(413, JSON.stringify({ error: "a.jar exceeds the 512 MB limit" }))).toBe("a.jar exceeds the 512 MB limit");
  });
  it.each([
    [413, "<html><body>413 Request Entity Too Large</body></html>", /Too large for one browser upload/],
    [502, "<html>Bad gateway</html>", /proxy error/],
    [524, "", /proxy error/],
    [401, "", /sign in/],
    [0, "", /connection/],
    [418, "<html>", /HTTP 418/],
  ])("maps %i %j to human text", (status, body, re) => {
    expect(describeUploadFailure(status, body)).toMatch(re);
  });
});

describe("checkUploadName allows normal Minecraft files and blocks only dangerous names", () => {
  it.each(["a.jar", "x.yml", "x.yaml", "x.toml", "x.json", "server.properties", "a.txt", "latest.log", "i.png", "level.dat", "r.0.0.mca", "b.schem", "b.schematic", "p.nbt", "pack.mcmeta", "LICENSE", ".gitignore", "my world.zip"])("%s", (n) => {
    expect(checkUploadName(n)).toBeNull();
  });
  it.each(["", "..", ".", "a/b", "a\\b", "a\0b", "CON", "nul.txt", "COM1", "x".repeat(256), "bad."])("rejects %j", (n) => {
    expect(checkUploadName(n)).not.toBeNull();
  });
});
