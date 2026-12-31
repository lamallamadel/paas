"use client";

import Link from "next/link";
import type { AuditEntry } from "@/lib/control-plane-client";
import { formatDate } from "@/lib/operations";
import { operationLabel } from "@/lib/project-health";
import { usePolled } from "@/lib/use-polled";
import { Issues } from "./detail";
import { panel } from "./project-list";
import { StatusText, type StatusTone } from "./status-text";
import { ErrorPanel, LoadingPanel } from "./ui-state";

const OUTCOMES: Record<AuditEntry["outcome"], { tone: StatusTone; label: string }> = {
  accepted: { tone: "ok", label: "Acceptée" },
  refused: { tone: "attention", label: "Refusée" },
  failed: { tone: "error", label: "En échec" },
};

export function AuditView() {
  const { data, error, reload } = usePolled<{ entries: AuditEntry[] }>("/api/audit", "Le journal n’a pas pu être chargé.");

  return (
    <div className="space-y-6">
      <div>
        <Link href="/operations" className="text-sm text-[var(--color-text-muted)] hover:underline">
          Opérations
        </Link>
        <h1 className="mt-1 text-[28px] font-semibold leading-tight">Journal des demandes</h1>
        <p className="mt-1.5 text-sm text-[var(--color-text-muted)]">
          Qui a demandé quoi, y compris les refus. Les 200 plus récentes, conservées un an.
        </p>
      </div>

      {data && error && <Issues items={[`La liste n’est plus à jour : ${error}`]} />}
      {!data ? (
        error ? <ErrorPanel message={error} onRetry={reload} /> : <LoadingPanel />
      ) : data.entries.length === 0 ? (
        <p className={`p-6 text-sm text-[var(--color-text-muted)] ${panel}`}>Aucune demande pour le moment.</p>
      ) : (
        <ul className={`divide-y divide-[var(--color-border)] ${panel}`}>
          {data.entries.map((entry, index) => {
            const { tone, label } = OUTCOMES[entry.outcome];
            return (
              <li key={`${entry.at}-${index}`} className="flex items-start justify-between gap-4 px-5 py-3.5 text-sm">
                <div className="min-w-0">
                  <div className="text-[15px] font-medium [overflow-wrap:anywhere]">
                    {operationLabel(entry.action, { name: entry.target })}
                  </div>
                  <div className="mt-0.5 text-[var(--color-text-muted)]">
                    {formatDate(entry.at)} · par {entry.actorName ?? entry.actorId}
                  </div>
                </div>
                <StatusText tone={tone}>{label}</StatusText>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
