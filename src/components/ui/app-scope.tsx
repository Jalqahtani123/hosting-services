"use client";

import { createContext, useContext, type ReactNode } from "react";

/** True inside the signed-in app shells (AppShell, ServerPanel). Portaled overlays (Modal, Drawer, add-on preview) escape the `[data-app]` wrapper, so they read this to re-apply the scope; storefront modals render outside it and stay unscoped. */
const AppScopeContext = createContext(false);

export function AppScopeProvider({ children }: { children: ReactNode }) {
  return <AppScopeContext.Provider value={true}>{children}</AppScopeContext.Provider>;
}

export function useAppScope() {
  return useContext(AppScopeContext);
}
