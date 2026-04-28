import { isReadOnlyMode } from "@/lib/runtime-config";
import { ProjectDetailClient } from "@/components/project-detail-client";

export const dynamic = "force-dynamic";

export default async function ProjectDetailPage({
  params,
}: {
  params: Promise<{ name: string }>;
}) {
  const { name } = await params;
  const readOnly = isReadOnlyMode;
  
  return <ProjectDetailClient name={name} readOnly={readOnly} />;
}
