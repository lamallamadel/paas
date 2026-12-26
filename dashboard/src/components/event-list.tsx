"use client";

import { useState } from "react";
import { recentFirst } from "@/lib/diagnostics";
import { readableWarning } from "@/lib/project-health";
import type { AppEvent } from "@/lib/types";
import { usePolled } from "@/lib/use-polled";
import { Issues } from "./detail";
import { panel } from "./project-list";
import { StatusText } from "./status-text";
import { ErrorPanel, LoadingPanel } from "./ui-state";

const dateTime = new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "medium" });

/** Kubernetes events of an app or of a project. */
export function EventList({ url }: { url: string }) {
  const { data, error, reload } = usePolled<{ events?: AppEvent[]; warnings?: string[] }>(
    url,
    "Les événements n’ont pas pu être chargés.",
    15_000
  );
  const [warningsOnly, setWarningsOnly] = useState(false);

  if (!data) return error ? <ErrorPanel message={error} onRetry={reload} /> : <LoadingPanel />;

  const all = data.events ?? [];
  const events = recentFirst(warningsOnly ? all.filter((event) => event.type === "Warning") : all);
  const unavailable = (data.warnings ?? []).length > 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-[28px] font-semibold leading-tight">Événements</h1>
        <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm">
          <input
            type="checkbox"
            checked={warningsOnly}
            onChange={(event) => setWarningsOnly(event.target.checked)}
            className="h-4 w-4 accent-[var(--color-primary)]"
          />
          Avertissements seulement
        </label>
      </div>

      <Issues
        items={[
          ...(data.warnings ?? []).map(readableWarning),
          ...(error ? ["La dernière actualisation a échoué : cette liste peut être périmée."] : []),
        ]}
      />

      {events.length === 0 ? (
        !unavailable && (
          <p className={`p-6 text-sm text-[var(--color-text-muted)] ${panel}`}>
            {warningsOnly && all.length > 0
              ? "Aucun avertissement."
              : "Aucun événement récent. Kubernetes les efface au bout d’une heure par défaut."}
          </p>
        )
      ) : (
        <ul className={`divide-y divide-[var(--color-border)] ${panel}`}>
          {events.map((event, index) => (
            <li key={`${event.lastTimestamp}-${event.reason}-${index}`} className="px-5 py-3.5 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <span className="font-medium">
                  <StatusText tone={event.type === "Warning" ? "attention" : "unknown"}>
                    {event.type === "Warning" && <span className="sr-only">Avertissement : </span>}
                    {event.reason ?? "Sans motif"}
                  </StatusText>
                </span>
                <span className="text-[var(--color-text-muted)]">
                  {(event.count ?? 1) > 1 && `${event.count} fois, dernière le `}
                  {event.lastTimestamp ? (
                    <time dateTime={event.lastTimestamp}>{dateTime.format(new Date(event.lastTimestamp))}</time>
                  ) : (
                    "Date inconnue"
                  )}
                </span>
              </div>
              <div className="mt-1 pl-4 [overflow-wrap:anywhere]">
                {event.message && <p>{event.message}</p>}
                <p className="mt-0.5 font-mono text-[13px] text-[var(--color-text-muted)]">
                  {[event.involvedObject?.kind, event.involvedObject?.name].filter(Boolean).join("/")}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
