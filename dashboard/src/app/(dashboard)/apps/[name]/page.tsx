import { isReadOnlyMode } from "@/lib/runtime-config";
import { AppDetailClient } from "@/components/app-detail-client";

export const dynamic = "force-dynamic";

export default async function AppDetailPage({
  params,
}: {
  params: Promise<{ name: string }>;
}) {
  const { name } = await params;
  const readOnly = isReadOnlyMode;
  
  return <AppDetailClient name={name} readOnly={readOnly} />;
}
