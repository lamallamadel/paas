"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { LogViewer } from "@/components/log-viewer";

export default function LogsPage() {
  const params = useParams();
  const name = params.name as string;

  return (
    <div>
      <div className="flex items-center gap-2 text-sm text-[var(--color-text-muted)] mb-4">
        <Link href="/" className="hover:text-[var(--color-text)] transition-colors">
          Apps
        </Link>
        <span>/</span>
        <Link
          href={`/apps/${name}`}
          className="hover:text-[var(--color-text)] transition-colors"
        >
          {name}
        </Link>
        <span>/</span>
        <span className="text-[var(--color-text)]">Logs</span>
      </div>

      <div className="flex gap-1 border-b border-[var(--color-border)] mb-6">
        <Tab href={`/apps/${name}`} label="Overview" />
        <Tab href={`/apps/${name}/logs`} label="Logs" active />
        <Tab href={`/apps/${name}/events`} label="Events" />
        <Tab href={`/apps/${name}/manifests`} label="Manifests" />
      </div>

      <LogViewer appName={name} />
    </div>
  );
}

function Tab({
  href,
  label,
  active,
}: {
  href: string;
  label: string;
  active?: boolean;
}) {
  return (
    <Link
      href={href}
      className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
        active
          ? "border-[var(--color-accent)] text-[var(--color-text)]"
          : "border-transparent text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
      }`}
    >
      {label}
    </Link>
  );
}
