import { AppDetailClient } from "@/components/app-detail-client";

export const dynamic = "force-dynamic";

export default async function AppDetailPage({
  params,
}: {
  params: Promise<{ name: string }>;
}) {
  const { name } = await params;
  
  return <AppDetailClient name={name} />;
}
