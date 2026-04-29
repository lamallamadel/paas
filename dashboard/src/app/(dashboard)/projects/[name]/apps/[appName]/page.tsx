import { AppDetailClient } from "@/components/app-detail-client";

export const dynamic = "force-dynamic";

export default async function ProjectAppDetailPage({
  params,
}: {
  params: Promise<{ name: string; appName: string }>;
}) {
  const { appName } = await params;
  
  return <AppDetailClient name={appName} />;
}
