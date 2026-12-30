"use client";

import Link from "next/link";
import { useState } from "react";
import {
  duration,
  formatDate,
  isStalled,
  operationDetails,
  operationHref,
  type Operation,
  type OperationsPage,
} from "@/lib/operations";
import { operationLabel } from "@/lib/project-health";
import { usePolled } from "@/lib/use-polled";
import { secondaryButton, Warnings } from "./detail";
import { OperationStatus } from "./recent-operations";
import { ErrorPanel, LoadingPanel } from "./ui-state";

/** Largest page that the control plane returns. */
const MAX = 200;

const card =
  "rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-[var(--shadow-sm)]";

const FILTERS = [
  ["", "Toutes"],
  ["failed", "Échouées"],
  ["running", "En cours"],
  ["accepted", "En file"],
  ["succeeded", "Réussies"],
] as const;

export function OperationsHistoryView() {
  const [status, setStatus] = useState("");
  const [limit, setLimit] = useState(50);
  const { data, error, loading, reload } = usePolled<OperationsPage & { status?: string | null }>(
    `/api/operations?limit=${limit}${status ? `&status=${status}` : ""}`,
    "Les opérations n’ont pas pu être chargées."
  );
  // Right after a change of filter, the last answer is still the one of the previous filter.
  const outdated = data !== null && (data.status ?? "") !== status;
  const operations = data?.operations ?? [];
  const stalled = operations.filter((operation) => isStalled(operation, Date.now())).length;

  return (
    <div className="space-y-6">
      <div className={card}>
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-[var(--color-text-muted)]">Control plane</p>
            <h1 className="mt-1 text-2xl font-semibold">Opérations</h1>
            <p className="mt-2 text-sm text-[var(--color-text-muted)]">
              Tout ce que la plateforme a exécuté, du plus récent au plus ancien.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              aria-label="Filtrer par état"
              value={status}
              onChange={(event) => {
                setStatus(event.target.value);
                setLimit(50);
              }}
              className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-sm"
            >
              {FILTERS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <button type="button" onClick={reload} disabled={loading} className={secondaryButton}>
              Actualiser
            </button>
          </div>
        </div>
      </div>

      {stalled > 0 && (
        <Warnings
          items={[
            `${stalled === 1 ? "Une opération attend" : `${stalled} opérations attendent`} depuis plus de 5 minutes. Le service qui les exécute est peut-être arrêté.`,
          ]}
        />
      )}
      {data && error && <Warnings items={[`La liste n’est plus à jour : ${error}`]} />}

      {!data || (outdated && !error) ? (
        error ? <ErrorPanel message={error} onRetry={reload} /> : <LoadingPanel />
      ) : outdated ? null : (
        <div className={card}>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-semibold">Historique</h2>
            <span className="text-xs text-[var(--color-text-muted)]">
              {operations.length} sur {data.total}
            </span>
          </div>
          {operations.length === 0 && (
            <p className="text-sm text-[var(--color-text-muted)]">
              {status ? "Aucune opération dans cet état." : "Aucune opération pour le moment."}
            </p>
          )}
          <ul className="space-y-3">
            {operations.map((operation) => (
              <OperationRow key={operation.operationId} operation={operation} />
            ))}
          </ul>
          {data.total > operations.length && limit < MAX && (
            <button type="button" onClick={() => setLimit(MAX)} disabled={loading} className={`mt-4 ${secondaryButton}`}>
              Afficher plus
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function OperationRow({ operation }: { operation: Operation }) {
  const label = operationLabel(operation.type, operation.target);
  const href = operationHref(operation);
  const failure = operationDetails(operation);
  const took = duration(operation.startedAt, operation.finishedAt);
  const facts = [
    formatDate(operation.createdAt),
    operation.actorName && `par ${operation.actorName}`,
    took && `durée ${took}`,
  ].filter(Boolean);

  return (
    <li className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] px-4 py-3 text-sm">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="font-medium [overflow-wrap:anywhere]">
            {href ? (
              <Link href={href} className="hover:underline">
                {label}
              </Link>
            ) : (
              label
            )}
          </div>
          <div className="mt-1 text-xs text-[var(--color-text-muted)]">{facts.join(" · ")}</div>
        </div>
        <OperationStatus status={operation.status} />
      </div>
      {failure && (
        <p className="mt-3 whitespace-pre-wrap rounded-lg border border-red-500/20 bg-red-500/5 px-3 py-2 text-xs text-red-300 [overflow-wrap:anywhere]">
          {failure}
        </p>
      )}
      <details className="mt-2 text-xs text-[var(--color-text-muted)]">
        <summary className="cursor-pointer select-none">Détails techniques</summary>
        <div className="mt-1 font-mono [overflow-wrap:anywhere]">
          {operation.operationId} · {operation.type}
        </div>
      </details>
    </li>
  );
}
