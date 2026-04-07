"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import type { AppDiffPayload } from "@/lib/types";

export default function ProjectDiffPage() {
  const params = useParams();
  const name = params.name as string;
  const [payload, setPayload] = useState<AppDiffPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/projects/${name}/diff`, { cache: "no-store" })
      .then((response) => response.json())
      .then((data) => {
        if (data.error) throw new Error(data.error);
        setPayload(data);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Failed to load diff");
      })
      .finally(() => setLoading(false));
  }, [name]);

  if (loading) {
    return (
      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-12 text-center">
        <div className="inline-block w-5 h-5 border-2 border-[var(--color-accent)] border-t-transparent rounded-full animate-spin" />
        <p className="mt-3 text-sm text-[var(--color-text-muted)]">
          Computing diff...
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

  return (
    <div className="space-y-4">
      {(payload?.warnings ?? []).map((warning) => (
        <div
          key={warning}
          className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-300"
        >
          {warning}
        </div>
      ))}

      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 text-sm text-[var(--color-text-muted)]">
        {payload?.hasChanges
          ? "Changes detected between rendered manifests and cluster."
          : "No diff detected."}
      </div>

      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-4">
        <pre className="whitespace-pre-wrap break-all text-sm font-mono text-[var(--color-text)]">
          {payload?.diff || "No diff output."}
        </pre>
      </div>
    </div>
  );
}
