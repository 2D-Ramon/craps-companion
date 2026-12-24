import { StatsHub } from "@/components/StatsHub";
import { statsTabFromQuery } from "@/lib/nav";

export default async function StatsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const tab = statsTabFromQuery((await searchParams).tab);
  return <StatsHub initialTab={tab} />;
}
