import Link from "next/link";
import { CreateAppForm } from "@/components/create-app-form";

export default function NewAppPage() {

  return (
    <div>
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-sm text-[var(--color-text-muted)] mb-4">
        <Link
          href="/"
          className="hover:text-[var(--color-text)] transition-colors"
        >
          Apps
        </Link>
        <span>/</span>
        <span className="text-[var(--color-text)]">Create</span>
      </div>

      <h1 className="text-2xl font-bold mb-6">Create New App</h1>

      <CreateAppForm />
    </div>
  );
}
