"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import type { AppDiffPayload } from "@/lib/types";

export default function DiffPage() {
  const params = useParams();
  const name = params.name as string;
  const [payload, setPayload] = useState<AppDiffPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/apps/${name}/diff`, { cache: "no-store" })
      .then((response) => response.json())
      .then((data) => {
        if (data.error) {
          throw new Error(data.error);
        }
        setPayload(data);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Failed to load diff");
      })
      .finally(() => setLoading(false));
  }, [name]);

  return (
    <div>
      <Header name={name} label="Diff" />

      {loading ? (
        <LoadingBox label="Computing diff..." />
      ) : error ? (
        <ErrorBox label={error} />
      ) : (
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
            {payload?.hasChanges ? "Changes detected between rendered manifests and cluster." : "No diff detected."}
          </div>

          <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-4">
            <pre className="whitespace-pre-wrap break-all text-sm font-mono text-[var(--color-text)]">
              {payload?.diff || "No diff output."}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}

function Header({ name, label }: { name: string; label: string }) {
  return (
    <>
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
        <span className="text-[var(--color-text)]">{label}</span>
      </div>
      <div className="flex gap-1 border-b border-[var(--color-border)] mb-6">
        <Tab href={`/apps/${name}`} label="Overview" />
        <Tab href={`/apps/${name}/logs`} label="Logs" />
        <Tab href={`/apps/${name}/events`} label="Events" />
        <Tab href={`/apps/${name}/manifests`} label="Manifests" />
        <Tab href={`/apps/${name}/diff`} label="Diff" active />
        <Tab href={`/apps/${name}/doctor`} label="Doctor" />
      </div>
    </>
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

function LoadingBox({ label }: { label: string }) {
  return (
    <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-12 text-center">
      <div className="inline-block w-5 h-5 border-2 border-[var(--color-accent)] border-t-transparent rounded-full animate-spin" />
      <p className="mt-3 text-sm text-[var(--color-text-muted)]">{label}</p>
    </div>
  );
}

function ErrorBox({ label }: { label: string }) {
  return (
    <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-6 text-center">
      <p className="text-red-400">{label}</p>
    </div>
  );
}
