import { Fragment, type ReactNode } from "react";

/** `**word**` -> <b>word</b>. Pure (no hooks), so server and client components share it. */
export function richOf(text: string): ReactNode {
  return text.split("**").map((part, i) => (i % 2 ? <b key={i} className="text-text-primary">{part}</b> : <Fragment key={i}>{part}</Fragment>));
}
