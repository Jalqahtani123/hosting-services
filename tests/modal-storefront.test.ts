import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// The portal and the post-mount effect do not run on the server: render inline and treat the modal as mounted.
vi.mock("react-dom", async (orig) => ({ ...(await orig<typeof import("react-dom")>()), createPortal: (node: unknown) => node }));
vi.mock("react", async (orig) => {
  const actual = await orig<typeof import("react")>();
  return { ...actual, useEffect: (fn: () => void) => { try { fn(); } catch { /* focus trap needs a DOM */ } }, useState: (init: unknown) => (init === false ? [true, () => {}] : actual.useState(init as never)) };
});

import { Modal } from "@/components/ui/primitives";

vi.stubGlobal("document", { body: {} });

const html = (storefront?: boolean) => renderToStaticMarkup(createElement(Modal, { open: true, onClose: () => {}, title: "T", storefront, children: "body" }));

describe("Modal storefront scope", () => {
  it("puts data-storefront on the portaled root only when opted in", () => {
    expect(html(true)).toMatch(/^<div[^>]* data-storefront=""/);
    expect(html(false)).not.toContain("data-storefront");
    expect(html()).not.toContain("data-storefront");
  });
});
