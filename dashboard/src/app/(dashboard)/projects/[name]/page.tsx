import { getProjectInfo } from "@/lib/paas-cli";
import { notFound } from "next/navigation";
import { ProjectOverview } from "@/components/project-overview";
import { isReadOnlyMode } from "@/lib/runtime-config";

export const dynamic = "force-dynamic";

export default async function ProjectDetailPage({
  params,
}: {
  params: Promise<{ name: string }>;
}) {
  const { name } = await params;
  try {
    const project = getProjectInfo(name);
    return <ProjectOverview initialProject={project} readOnly={isReadOnlyMode} />;
  } catch {
    notFound();
  }
}
