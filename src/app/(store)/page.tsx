import { getStoreData } from "@/lib/store-data";
import { getLocale } from "@/lib/i18n";
import { StorefrontSections } from "@/components/storefront/sections";

export default async function HomePage() {
  const data = await getStoreData(await getLocale());
  return <StorefrontSections {...data} />;
}
