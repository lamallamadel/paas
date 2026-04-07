"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { YamlViewer } from "@/components/yaml-viewer";

interface Manifest {
  name: string;
  content: string;
}

export default function ProjectAppManifestsPage() {
  const params = useParams();
  const name = params.appName as string;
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

  if (loading) {
    return (
      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-12 text-center">
        <div className="inline-block w-5 h-5 border-2 border-[var(--color-accent)] border-t-transparent rounded-full animate-spin" />
        <p className="mt-3 text-sm text-[var(--color-text-muted)]">
          Rendering manifests...
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-6 text-center">
        <p className="text-red-400">{error}</p>
      </div>
    );
  }

  return <YamlViewer manifests={manifests} />;
}
