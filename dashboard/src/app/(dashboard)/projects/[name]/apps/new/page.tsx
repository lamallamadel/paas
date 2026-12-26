import { CreateAppForm } from "@/components/create-app-form";

export default async function ProjectNewAppPage({ params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  return <CreateAppForm projectName={name} />;
}
