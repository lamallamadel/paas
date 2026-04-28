import { isReadOnlyMode } from "@/lib/runtime-config";
import { ProjectAppsClient } from "@/components/project-apps-client";

export const dynamic = "force-dynamic";

export default async function ProjectAppsPage({
  params,
}: {
  params: Promise<{ name: string }>;
}) {
  const { name } = await params;
  const readOnly = isReadOnlyMode;

  return <ProjectAppsClient name={name} readOnly={readOnly} />;
}
