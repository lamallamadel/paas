"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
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
import { canPerformAction } from "@/lib/permissions";
import { operationLabel } from "@/lib/project-health";
import { usePolled } from "@/lib/use-polled";
import { field, Issues, secondaryButton } from "./detail";
import { panel } from "./project-list";
import { OperationStatus } from "./recent-operations";
import { ErrorPanel, LoadingPanel } from "./ui-state";

/** Largest page that the control plane returns. */
const MAX = 200;

const FILTERS = [
  ["", "Toutes"],
  ["failed", "Échouées"],
  ["running", "En cours"],
  ["accepted", "En file"],
  ["succeeded", "Réussies"],
] as const;

export function OperationsHistoryView() {
  const { data: session } = useSession();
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
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-semibold leading-tight">Opérations</h1>
          <p className="mt-1.5 text-sm text-[var(--color-text-muted)]">
            Tout ce que la plateforme a exécuté, du plus récent au plus ancien.
          </p>
          {canPerformAction("audit:read", session?.roles) && (
            <Link href="/operations/audit" className="mt-2 inline-block text-sm text-[var(--color-primary)] hover:underline">
              Journal des demandes
            </Link>
          )}
        </div>
        <label className="block w-full text-sm font-medium sm:w-48">
          <span className="mb-2 block">État</span>
          <select
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setLimit(50);
            }}
            className={field}
          >
            {FILTERS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {stalled > 0 && (
        <Issues
          items={[
            `${stalled === 1 ? "Une opération attend" : `${stalled} opérations attendent`} depuis plus de 5 minutes. Le service qui les exécute est peut-être arrêté.`,
          ]}
        />
      )}
      {data && error && <Issues items={[`La liste n’est plus à jour : ${error}`]} />}

      {!data || (outdated && !error) ? (
        error ? <ErrorPanel message={error} onRetry={reload} /> : <LoadingPanel />
      ) : outdated ? null : operations.length === 0 ? (
        <p className={`p-6 text-sm text-[var(--color-text-muted)] ${panel}`}>
          {status ? "Aucune opération dans cet état." : "Aucune opération pour le moment."}
        </p>
      ) : (
        <>
          <ul className={`divide-y divide-[var(--color-border)] ${panel}`}>
            {operations.map((operation) => (
              <OperationRow key={operation.operationId} operation={operation} />
            ))}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-4 text-sm text-[var(--color-text-muted)]">
            <span>
              {operations.length} sur {data.total}
            </span>
            {data.total > operations.length && limit < MAX && (
              <button type="button" onClick={() => setLimit(MAX)} disabled={loading} className={secondaryButton}>
                Afficher plus
              </button>
            )}
          </div>
        </>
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
    <li className="px-5 py-3.5 text-sm">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="text-[15px] font-medium [overflow-wrap:anywhere]">
            {href ? (
              <Link href={href} className="hover:underline">
                {label}
              </Link>
            ) : (
              label
            )}
          </div>
          <div className="mt-0.5 text-[var(--color-text-muted)]">{facts.join(" · ")}</div>
        </div>
        <OperationStatus status={operation.status} />
      </div>
      {failure && <p className="mt-2 whitespace-pre-wrap [overflow-wrap:anywhere]">{failure}</p>}
      <details className="mt-2 text-[13px] text-[var(--color-text-muted)]">
        <summary className="cursor-pointer select-none">Détails techniques</summary>
        <div className="mt-1 font-mono [overflow-wrap:anywhere]">
          {operation.operationId} · {operation.type}
        </div>
      </details>
    </li>
  );
}
