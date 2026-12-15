import { describe, expect, it } from "vitest";
import { isInternalMessage, sanitizeServerForViewer, scrubInternalMessage, stripCraftyFields, viewerProvisioner } from "@/lib/customer-safe";

describe("customer isolation from Crafty", () => {
  const server = { id: "s1", name: "x", provisioner: "CRAFTY", craftyId: "uuid-1", craftyNodeId: "zimaos-local", port: 25600, nested: { craftyServerId: "z", keep: 1 }, list: [{ craftyId: "q", a: 1 }] };
  it("strips crafty fields deeply", () => {
    const out = stripCraftyFields(server) as Record<string, unknown>;
    expect(JSON.stringify(out)).not.toMatch(/craftyId|craftyNodeId|craftyServerId/);
    expect(out.nested).toEqual({ keep: 1 });
    expect(out.list).toEqual([{ a: 1 }]);
    expect(out.port).toBe(25600);
  });
  it("hides the CRAFTY backend from customers but not from staff", () => {
    expect(viewerProvisioner("CRAFTY", false)).toBe("MANAGED");
    expect(viewerProvisioner("CRAFTY", true)).toBe("CRAFTY");
    expect(viewerProvisioner("DOCKER", false)).toBe("DOCKER");
    const customer = sanitizeServerForViewer(server, false);
    expect(customer.provisioner).toBe("MANAGED");
    expect("craftyId" in customer).toBe(false);
    expect(sanitizeServerForViewer(server, true)).toBe(server);
  });
  it("scrubs hosts, ports, env names and the product name from error messages", () => {
    const msg = scrubInternalMessage("Cannot reach Crafty Controller: connect ECONNREFUSED 192.168.1.50:8443");
    expect(msg).not.toMatch(/8443|192\.168|crafty/i);
    const cfg = scrubInternalMessage("Crafty Controller is not configured (set CRAFTY_URL and CRAFTY_API_TOKEN)");
    expect(cfg).not.toMatch(/CRAFTY_|crafty/i);
    expect(scrubInternalMessage("Crafty API 500: https://crafty.lan:8443/api/v2/servers failed")).not.toMatch(/https?:|8443|crafty/i);
  });
  it("scrubs folder paths, container names and Docker wording", () => {
    const raw = "Docker API 500: cannot bind /DATA/AppData/driftpvp-servers/customer_my_world to driftpvp_customer_my_world (Docker Engine unreachable, /var/run/docker.sock)";
    const msg = scrubInternalMessage(raw);
    expect(msg).not.toMatch(/docker|DATA\/AppData|customer_|driftpvp_customer|\.sock/i);
    expect(scrubInternalMessage("moved to /DATA/AppData/driftpvp-servers/_archived/customer_abc_2026-12-20")).not.toMatch(/archived|customer_|DATA/i);
    expect(scrubInternalMessage("No such container: mc-cm0abcdefghijklmnopqrstu")).not.toMatch(/mc-cm0/);
  });
  it("flags internal messages so action wrappers scrub them", () => {
    expect(isInternalMessage("Docker API 404")).toBe(true);
    expect(isInternalMessage("failed in /DATA/AppData/x")).toBe(true);
    expect(isInternalMessage("driftpvp_customer_abc exited")).toBe(true);
    expect(isInternalMessage("Insufficient balance")).toBe(false);
  });
});
