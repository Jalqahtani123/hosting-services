import type { ReactNode } from "react";
import { requireUser } from "@/lib/session";

/** Auth gate for everything under /dashboard. The (main) group adds the app sidebar; the server panel has its own full-screen layout. */
export default async function DashboardRoot({ children }: { children: ReactNode }) {
  await requireUser();
  return children;
}
