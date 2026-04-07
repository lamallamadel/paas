"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import type { AppDoctorPayload } from "@/lib/types";

export default function ProjectDoctorPage() {
  const params = useParams();
  const name = params.name as string;
  const [payload, setPayload] = useState<AppDoctorPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/projects/${name}/doctor`, { cache: "no-store" })
      .then((response) => response.json())
      .then((data) => {
        if (data.error) throw new Error(data.error);
        setPayload(data);
      })
      .catch((err) => {
        setError(
          err instanceof Error ? err.message : "Failed to load doctor report"
        );
      })
      .finally(() => setLoading(false));
  }, [name]);

  if (loading) {
    return (
      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-12 text-center">
        <div className="inline-block w-5 h-5 border-2 border-[var(--color-accent)] border-t-transparent rounded-full animate-spin" />
        <p className="mt-3 text-sm text-[var(--color-text-muted)]">
          Running doctor...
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
      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3">
        <div className="text-xs uppercase tracking-wide text-[var(--color-text-muted)]">
          Overall status
        </div>
        <div className="mt-2 flex items-center gap-2">
          <StatusChip status={payload?.overallStatus ?? "warn"} />
          <span className="text-sm text-[var(--color-text-muted)]">
            {payload?.contract}
          </span>
        </div>
      </div>

      <div className="space-y-3">
        {payload?.steps.map((step) => (
          <div
            key={step.name}
            className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="font-medium">{step.name}</div>
              <StatusChip status={step.status} />
            </div>
            <p className="mt-2 text-sm text-[var(--color-text-muted)]">
              {step.message}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

function StatusChip({ status }: { status: "ok" | "warn" | "error" }) {
  const styles = {
    ok: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    warn: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    error: "bg-red-500/15 text-red-300 border-red-500/30",
  };

  return (
    <span
      className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${styles[status]}`}
    >
      {status.toUpperCase()}
    </span>
  );
}
