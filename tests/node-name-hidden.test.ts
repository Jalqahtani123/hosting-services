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

describe("customerErrorMessage port allocation", () => {
  it("never leaks the node name from port allocation errors", async () => {
    const { customerErrorMessage } = await import("@/lib/customer-safe");
    for (const m of ["No free customer ports left on ZimaOS Local (25000-25100)", "Node ZimaOS Local has no ports inside the customer pool 25600-25699"]) {
      const out = customerErrorMessage(new Error(m));
      expect(out).not.toContain("ZimaOS");
      expect(out).toBe("No free ports are available right now, please try again later.");
    }
  });
  it("leaves staff-only paths (trial/deploy services) raw", () => {
    expect(fs.readFileSync("src/lib/servers.ts", "utf8")).toContain("No free customer ports left on ${node.name}");
  });
});
