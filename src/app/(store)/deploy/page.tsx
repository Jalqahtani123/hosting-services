import { redirect } from "next/navigation";
import { orderRedirectTarget } from "@/lib/store-routes";

/** /deploy is the short link for the configurator, forwarded with its query string intact. */
export default async function DeployRedirect({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  redirect(orderRedirectTarget(await searchParams));
}
