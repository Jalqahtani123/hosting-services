import { StoreSkeleton } from "@/components/ui/skeletons";

export default function Loading() {
  return <StoreSkeleton hero={false} cards={9} />;
}
