"use client";

import { createContext, useContext } from "react";
import { translate, type Lang } from "@/lib/i18n-dict";

export type DemoContextValue = {
  lang: Lang;
  tr: (key: string, vars?: Record<string, string | number>) => string;
  /** Shows the "Sandbox: not available in the demo" notice. Every disabled action calls this instead of doing anything. */
  sandbox: () => void;
};

const fallback: DemoContextValue = { lang: "en", tr: (k, v) => translate("en", k, v), sandbox: () => {} };
const DemoContext = createContext<DemoContextValue>(fallback);

export const DemoProvider = DemoContext.Provider;
export const useDemo = () => useContext(DemoContext);
