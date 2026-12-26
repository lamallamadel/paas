"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { OperationsListPayload } from "@/lib/control-plane-client";
import { operationLabel } from "@/lib/project-health";
import { ApiError, apiGet } from "@/lib/ui-api";
import { StatusText, type StatusTone } from "./status-text";

const display: Record<string, { tone: StatusTone; label: string }> = {
  accepted: { tone: "progress", label: "En file" },
  running: { tone: "progress", label: "En cours" },
  succeeded: { tone: "ok", label: "Réussie" },
  failed: { tone: "error", label: "Échouée" },
};

const dateFormat = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

function formatDate(value?: string): string {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? dateFormat.format(date) : "Date inconnue";
}

export function RecentOperations() {
  const [operations, setOperations] = useState<OperationsListPayload["operations"] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const load = async () => {
      try {
        const payload = await apiGet<OperationsListPayload>("/api/operations?limit=5");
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
      <div className="flex items-baseline justify-between gap-4 pb-2">
        <h2 id="recent-operations" className="text-base font-semibold">
          Opérations récentes
        </h2>
        <Link href="/operations" className="text-sm text-[var(--color-primary)] hover:underline">
          Tout voir
        </Link>
      </div>

      {error ? (
        <p className="py-3 text-sm text-[var(--color-text-muted)]">{error}</p>
      ) : operations === null ? (
        <p className="py-3 text-sm text-[var(--color-text-muted)]">Chargement…</p>
      ) : operations.length === 0 ? (
        <p className="py-3 text-sm text-[var(--color-text-muted)]">Aucune opération pour le moment.</p>
      ) : (
        <ul className="divide-y divide-[var(--color-border)]">
          {operations.map((operation) => {
            const status = display[operation.status] ?? { tone: "unknown" as const, label: operation.status };
            return (
              <li key={operation.operationId} className="flex items-start justify-between gap-4 py-3">
                <div className="min-w-0">
                  <div className="text-sm [overflow-wrap:anywhere]">
                    {operationLabel(operation.type, operation.target)}
                  </div>
                  <div className="mt-0.5 text-[13px] text-[var(--color-text-muted)]">
                    {formatDate(operation.createdAt)}
                  </div>
                </div>
                <StatusText tone={status.tone}>{status.label}</StatusText>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
