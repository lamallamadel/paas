import Link from "next/link";
import { CreateAppForm } from "@/components/create-app-form";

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
          Apps
        </Link>
        <span>/</span>
        <span className="text-[var(--color-text)]">Create</span>
      </div>

      <h1 className="text-2xl font-bold mb-6">Create New App</h1>

      <CreateAppForm projectName={name} />
    </div>
  );
}
