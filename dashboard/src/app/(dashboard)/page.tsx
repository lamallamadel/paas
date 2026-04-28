import { isReadOnlyMode } from "@/lib/runtime-config";
import { HomeDashboardClient } from "@/components/home-dashboard-client";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const readOnly = isReadOnlyMode;
  
  return <HomeDashboardClient readOnly={readOnly} />;
}
