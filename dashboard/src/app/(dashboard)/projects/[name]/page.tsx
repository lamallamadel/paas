import { ProjectDetailClient } from "@/components/project-detail-client";

export const dynamic = "force-dynamic";

export default async function ProjectDetailPage({
  params,
}: {
  params: Promise<{ name: string }>;
}) {
  const { name } = await params;
  
  return <ProjectDetailClient name={name} />;
}
