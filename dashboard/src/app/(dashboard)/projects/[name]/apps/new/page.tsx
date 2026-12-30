import { CreateAppForm } from "@/components/create-app-form";

// The domain is read when the page is asked for, not when the image is built.
export const dynamic = "force-dynamic";

export default async function ProjectNewAppPage({
  params,
}: {
  params: Promise<{ name: string }>;
}) {
  const { name } = await params;

  return (
    <div>
      <h1 className="text-2xl font-bold mb-6">Nouvelle application</h1>

      <CreateAppForm projectName={name} domain={process.env.PAAS_DOMAIN || "dev.local"} />
    </div>
  );
}
