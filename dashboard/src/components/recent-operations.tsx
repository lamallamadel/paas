"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { formatDate, type Operation, type OperationsPage } from "@/lib/operations";
import { operationLabel } from "@/lib/project-health";
import { ApiError, apiGet } from "@/lib/ui-api";
import { panel } from "./detail";

const display: Record<string, { tone: string; label: string }> = {
  accepted: { tone: "border-sky-500/30 bg-sky-500/10 text-sky-300", label: "En file" },
  running: { tone: "border-sky-500/30 bg-sky-500/10 text-sky-300", label: "En cours" },
  succeeded: { tone: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300", label: "Réussie" },
  failed: { tone: "border-red-500/30 bg-red-500/10 text-red-300", label: "Échouée" },
};

export function OperationStatus({ status }: { status: string }) {
  const { tone, label } = display[status] ?? {
    tone: "border-zinc-500/30 bg-zinc-500/10 text-zinc-300",
    label: status,
  };
  return (
    <span
      className={`inline-flex shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] ${tone}`}
    >
      {label}
    </span>
  );
}

export function RecentOperations() {
  const [operations, setOperations] = useState<Operation[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const load = async () => {
      try {
        const payload = await apiGet<OperationsPage>("/api/operations?limit=5");
        if (!active) return;
        setOperations(payload.operations ?? []);
        setError(null);
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof ApiError && err.status === 403
            ? "Votre rôle ne donne pas accès aux opérations."
            : "Impossible de charger les opérations."
        );
      }
    };

    load();
    const timer = window.setInterval(load, 15_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  return (
    <section aria-labelledby="recent-operations">
      <div className="mb-4 flex items-center justify-between gap-4">
        <h2 id="recent-operations" className="text-lg font-semibold">
          Opérations récentes
        </h2>
        <Link href="/operations" className="text-sm text-[var(--color-accent)] hover:underline">
          Tout voir
        </Link>
      </div>

      {error ? (
        <p className={`px-4 py-3 text-sm text-[var(--color-text-muted)] ${panel}`}>{error}</p>
      ) : operations === null ? (
        <p className={`px-4 py-3 text-sm text-[var(--color-text-muted)] ${panel}`}>Chargement…</p>
      ) : operations.length === 0 ? (
        <p className={`px-4 py-3 text-sm text-[var(--color-text-muted)] ${panel}`}>Aucune opération pour le moment.</p>
      ) : (
        <ul className={`divide-y divide-[var(--color-border)] ${panel}`}>
          {operations.map((operation) => {
            return (
              <li key={operation.operationId} className="flex items-start justify-between gap-4 px-4 py-3">
                <div className="min-w-0">
                  <div className="text-sm [overflow-wrap:anywhere]">
                    {operationLabel(operation.type, operation.target)}
                  </div>
                  <div className="mt-0.5 text-[13px] text-[var(--color-text-muted)]">
                    {formatDate(operation.createdAt)}
                  </div>
                </div>
                <OperationStatus status={operation.status} />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
