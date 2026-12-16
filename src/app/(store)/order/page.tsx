import { redirect } from "next/navigation";
import { orderRedirectTarget } from "@/lib/store-routes";

/** /order duplicated the plans page and the custom builder; it now forwards to whichever one the link meant. */
export default async function OrderRedirect({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  redirect(orderRedirectTarget(await searchParams));
}
