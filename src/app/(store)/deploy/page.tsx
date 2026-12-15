import { redirect } from "next/navigation";
import { queryString } from "@/lib/order-initial";

/** /deploy is the short link for the configurator — forwards to /order with the query string intact. */
export default async function DeployRedirect({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const qs = queryString(await searchParams);
  redirect(`/order${qs ? `?${qs}` : ""}`);
}
