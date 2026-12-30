import Link from "next/link";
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
      <div className="flex items-center gap-2 text-sm text-[var(--color-text-muted)] mb-4">
        <Link
          href={`/projects/${name}`}
          className="hover:text-[var(--color-text)] transition-colors"
        >
          {name}
        </Link>
        <span>/</span>
        <Link
          href={`/projects/${name}/apps`}
          className="hover:text-[var(--color-text)] transition-colors"
        >
          Applications
        </Link>
        <span>/</span>
        <span className="text-[var(--color-text)]">Nouvelle</span>
      </div>

      <h1 className="text-2xl font-bold mb-6">Nouvelle application</h1>

      <CreateAppForm projectName={name} domain={process.env.PAAS_DOMAIN || "dev.local"} />
    </div>
  );
}
