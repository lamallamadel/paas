import { notFound } from "next/navigation";
import { ProjectOverview } from "@/components/project-overview";
import { getProjectInfoViaControlPlane } from "@/lib/control-plane-client";
import { isReadOnlyMode } from "@/lib/runtime-config";

export const dynamic = "force-dynamic";

export default async function ProjectDetailPage({
  params,
}: {
  params: Promise<{ name: string }>;
}) {
  const { name } = await params;
  const project = await getProjectInfoViaControlPlane(name);

  if (!project) {
    notFound();
  }

  return <ProjectOverview initialProject={project} readOnly={isReadOnlyMode} />;
}
