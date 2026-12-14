import { getStoreData } from "@/lib/store-data";
import { StorefrontSections } from "@/components/storefront/sections";

export default async function HomePage() {
  const data = await getStoreData();
  return <StorefrontSections {...data} />;
}
