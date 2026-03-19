"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import type { AppDoctorPayload } from "@/lib/types";

export default function DoctorPage() {
  const params = useParams();
  const name = params.name as string;
  const [payload, setPayload] = useState<AppDoctorPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/apps/${name}/doctor`, { cache: "no-store" })
      .then((response) => response.json())
      .then((data) => {
        if (data.error) {
          throw new Error(data.error);
        }
        setPayload(data);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Failed to load doctor report");
      })
      .finally(() => setLoading(false));
  }, [name]);

  return (
    <div>
      <Header name={name} label="Doctor" />

      {loading ? (
        <LoadingBox label="Running doctor..." />
      ) : error ? (
        <ErrorBox label={error} />
      ) : (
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
        <Tab href={`/apps/${name}/diff`} label="Diff" />
        <Tab href={`/apps/${name}/doctor`} label="Doctor" active />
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

function StatusChip({ status }: { status: "ok" | "warn" | "error" }) {
  const styles = {
    ok: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    warn: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    error: "bg-red-500/15 text-red-300 border-red-500/30",
  };

  return (
    <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${styles[status]}`}>
      {status.toUpperCase()}
    </span>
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
