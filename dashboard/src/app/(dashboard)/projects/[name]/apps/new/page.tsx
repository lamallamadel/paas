import Link from "next/link";
import { CreateAppForm } from "@/components/create-app-form";
import { isReadOnlyMode } from "@/lib/runtime-config";

export default async function ProjectNewAppPage({
  params,
}: {
  params: Promise<{ name: string }>;
}) {
  const { name } = await params;

  if (isReadOnlyMode) {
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
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-6 text-amber-300">
          Dashboard is running in read-only mode. App creation is disabled in
          this environment.
        </div>
      </div>
    );
  }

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
