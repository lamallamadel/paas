"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { YamlViewer } from "@/components/yaml-viewer";

interface Manifest {
  name: string;
  content: string;
}

export default function ManifestsPage() {
  const params = useParams();
  const name = params.name as string;
  const [manifests, setManifests] = useState<Manifest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/apps/${name}/manifests`)
      .then((res) => res.json())
      .then((data) => {
        if (data.error) {
          setError(data.error);
        } else {
          setManifests(data.manifests ?? []);
        }
      })
      .catch(() => setError("Failed to load manifests"))
      .finally(() => setLoading(false));
  }, [name]);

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
        <Link
          href={`/apps/${name}`}
          className="hover:text-[var(--color-text)] transition-colors"
        >
          {name}
        </Link>
        <span>/</span>
        <span className="text-[var(--color-text)]">Manifests</span>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 border-b border-[var(--color-border)] mb-6">
        <Link
          href={`/apps/${name}`}
          className="px-4 py-2 text-sm font-medium border-b-2 border-transparent text-[var(--color-text-muted)] hover:text-[var(--color-text)] transition-colors"
        >
          Overview
        </Link>
        <Link
          href={`/apps/${name}/logs`}
          className="px-4 py-2 text-sm font-medium border-b-2 border-transparent text-[var(--color-text-muted)] hover:text-[var(--color-text)] transition-colors"
        >
          Logs
        </Link>
        <Link
          href={`/apps/${name}/events`}
          className="px-4 py-2 text-sm font-medium border-b-2 border-transparent text-[var(--color-text-muted)] hover:text-[var(--color-text)] transition-colors"
        >
          Events
        </Link>
        <Link
          href={`/apps/${name}/manifests`}
          className="px-4 py-2 text-sm font-medium border-b-2 border-[var(--color-accent)] text-[var(--color-text)]"
        >
          Manifests
        </Link>
      </div>

      {loading ? (
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-12 text-center">
          <div className="inline-block w-5 h-5 border-2 border-[var(--color-accent)] border-t-transparent rounded-full animate-spin" />
          <p className="mt-3 text-sm text-[var(--color-text-muted)]">
            Rendering manifests...
          </p>
        </div>
      ) : error ? (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-6 text-center">
          <p className="text-red-400">{error}</p>
        </div>
      ) : (
        <YamlViewer manifests={manifests} />
      )}
    </div>
  );
}
