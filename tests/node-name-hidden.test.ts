import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { customerNodeLabel } from "@/lib/customer-safe";

const node = { name: "ZimaOS Local", flag: "🇶🇦", region: "Doha, Qatar" };

describe("customerNodeLabel", () => {
  it("shows customers flag + region, never the node name", () => {
    expect(customerNodeLabel(node, false)).toBe("🇶🇦 Doha, Qatar");
    expect(customerNodeLabel(node, false)).not.toContain("ZimaOS");
  });
  it("falls back to a generic label without a region", () => {
    expect(customerNodeLabel({ ...node, region: "" }, false)).toBe("Hosting node");
    expect(customerNodeLabel({ name: "ZimaOS Local" }, false)).toBe("Hosting node");
    expect(customerNodeLabel({ name: "ZimaOS Local", flag: null, region: null }, false)).toBe("Hosting node");
  });
  it("lets staff see the real node name", () => {
    expect(customerNodeLabel(node, true)).toBe("🇶🇦 ZimaOS Local");
    expect(customerNodeLabel({ name: "ZimaOS Local" }, true)).toBe("ZimaOS Local");
    expect(customerNodeLabel({ region: "Doha, Qatar" }, true)).toBe("Doha, Qatar");
  });
});

describe("server page DTO", () => {
  const read = (p: string) => fs.readFileSync(p, "utf8");
  const page = read("src/app/dashboard/servers/[id]/page.tsx");
  it("never passes node.name to the client", () => {
    expect(page).not.toMatch(/node\??\.name/);
    expect(page).not.toContain("nodeName");
    expect(page).toContain("customerNodeLabel(server.node, isStaff(user))");
  });
  it("client components do not read a raw node name", () => {
    for (const f of ["src/components/server/types.ts", "src/components/panel/header.tsx", "src/components/server/billing-panel.tsx"]) {
      expect(read(f)).not.toMatch(/nodeName/);
    }
  });
});
