import { isReadOnlyMode } from "@/lib/runtime-config";
import { ProjectsListClient } from "@/components/projects-list-client";

export const dynamic = "force-dynamic";

export default async function ProjectsPage() {
  const readOnly = isReadOnlyMode;
  
  return <ProjectsListClient readOnly={readOnly} />;
}
