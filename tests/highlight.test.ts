import { describe, expect, it } from "vitest";
import { detectLang, tokenize, type HlLang } from "@/lib/highlight";

const join = (t: { text: string }[]) => t.map((x) => x.text).join("");
const types = (src: string, lang: HlLang) => tokenize(src, lang).filter((t) => t.type !== "plain").map((t) => `${t.type}:${t.text.trim()}`);

describe("detectLang", () => {
  it("maps extensions", () => {
    expect(detectLang("config.yml")).toBe("yaml");
    expect(detectLang("a.YAML")).toBe("yaml");
    expect(detectLang("x.json")).toBe("json");
    expect(detectLang("server.properties")).toBe("properties");
    expect(detectLang("pack.toml")).toBe("toml");
    expect(detectLang("readme.txt")).toBeNull();
  });
});

describe("tokenize round trip", () => {
  const samples: [string, HlLang][] = [
    ["# comment\nkey: value\nlist:\n  - a\n  - b: 2 # note\nflow: [1, 'x', true]\n", "yaml"],
    ['{\n  "a": 1,\n  "b": [true, null, "x\\"y"],\n  "c": {"d": -2.5e3}\n}\n', "json"],
    ["#Minecraft\r\nmotd=Hello world\r\nonline-mode=false\r\n", "properties"],
    ['[server]\nname = "x" # c\nport = 25565\n[[mods]]\nid = \'a\'\n', "toml"],
    ["", "yaml"],
    ["weird \u0000 text: : :\n\n\n", "yaml"],
    ['{"unterminated": "abc', "json"],
  ];
  it.each(samples)("keeps the text byte-identical (%#)", (src, lang) => {
    expect(join(tokenize(src, lang))).toBe(src);
  });
});

describe("yaml", () => {
  it("classifies keys, scalars and comments", () => {
    expect(types("max-players: 20\nonline: true\nname: \"Doha\"\n# hi", "yaml")).toEqual([
      "key:max-players", "punct::", "number:20", "key:online", "punct::", "bool:true", "key:name", "punct::", 'string:"Doha"', "comment:# hi",
    ]);
  });
  it("handles list items and trailing comments", () => {
    const t = types("- item # c", "yaml");
    expect(t).toContain("punct:-");
    expect(t).toContain("comment:# c");
  });
  it("does not treat # inside quotes as a comment", () => {
    expect(types('a: "x # y"', "yaml")).toContain('string:"x # y"');
  });
});

describe("json", () => {
  it("separates keys from string values", () => {
    expect(types('{"a": "b", "n": 3, "t": true, "z": null}', "json")).toEqual([
      "punct:{", 'key:"a"', "punct::", 'string:"b"', "punct:,", 'key:"n"', "punct::", "number:3", "punct:,", 'key:"t"', "punct::", "bool:true", "punct:,", 'key:"z"', "punct::", "bool:null", "punct:}",
    ]);
  });
});

describe("properties", () => {
  it("handles comments, = and : separators", () => {
    expect(types("# c\nmotd=A server\nlevel-seed: 42", "properties")).toEqual(["comment:# c", "key:motd", "punct:=", "key:level-seed", "punct::", "number:42"]);
  });
  it("marks booleans", () => {
    expect(types("pvp=true", "properties")).toContain("bool:true");
  });
});

describe("toml", () => {
  it("highlights sections, keys and values", () => {
    expect(types("[a.b]\nx = 1 # n", "toml")).toEqual(["section:[a.b]", "key:x", "punct:=", "number:1", "comment:# n"]);
  });
});
