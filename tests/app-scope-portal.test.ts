import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// The portal and the post-mount effect do not run on the server: render inline and treat overlays as mounted.
vi.mock("react-dom", async (orig) => ({ ...(await orig<typeof import("react-dom")>()), createPortal: (node: unknown) => node }));
vi.mock("react", async (orig) => {
  const actual = await orig<typeof import("react")>();
  return { ...actual, useEffect: (fn: () => void) => { try { fn(); } catch { /* focus trap needs a DOM */ } }, useState: (init: unknown) => (init === false ? [true, () => {}] : actual.useState(init as never)) };
});

import { Drawer, Modal } from "@/components/ui/primitives";
import { AppScopeProvider, useAppScope } from "@/components/ui/app-scope";

vi.stubGlobal("document", { body: {} });

const modal = (storefront?: boolean) => createElement(Modal, { open: true, onClose: () => {}, title: "T", storefront, children: "body" });
const drawer = () => createElement(Drawer, { open: true, onClose: () => {}, title: "T", children: "body" });
const scoped = (child: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(AppScopeProvider, null, child));
const plain = (child: ReturnType<typeof createElement>) => renderToStaticMarkup(child);

describe("app scope on portaled overlays", () => {
  it("Modal inside the provider carries data-app", () => {
    expect(scoped(modal(false))).toMatch(/^<div[^>]* data-app=""/);
    expect(scoped(modal())).toContain('data-app=""');
  });

  it("storefront Modal inside the provider keeps data-storefront and drops data-app", () => {
    const out = scoped(modal(true));
    expect(out).toContain('data-storefront=""');
    expect(out).not.toContain("data-app");
  });

  it("Modal without the provider has no data-app", () => {
    expect(plain(modal(false))).not.toContain("data-app");
    expect(plain(modal())).not.toContain("data-app");
  });

  it("Drawer carries data-app only inside the provider", () => {
    expect(scoped(drawer())).toContain('data-app=""');
    expect(plain(drawer())).not.toContain("data-app");
  });

  it("useAppScope defaults to false and is true under the provider", () => {
    const Probe = () => createElement("i", null, String(useAppScope()));
    expect(plain(createElement(Probe))).toBe("<i>false</i>");
    expect(scoped(createElement(Probe))).toBe("<i>true</i>");
  });
});
