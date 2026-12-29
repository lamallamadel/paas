import { CreateAppForm } from "@/components/create-app-form";

// The domain is read when the page is requested, not when the image is built.
export const dynamic = "force-dynamic";

export default async function ProjectNewAppPage({ params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  return <CreateAppForm projectName={name} domain={process.env.PAAS_DOMAIN || "dev.local"} />;
}
