import { ProjectServicesClient } from "@/components/project-services-client";

export const dynamic = "force-dynamic";

export default async function ProjectServicesPage({
  params,
}: {
  params: Promise<{ name: string }>;
}) {
  const { name } = await params;

  return <ProjectServicesClient name={name} />;
}
