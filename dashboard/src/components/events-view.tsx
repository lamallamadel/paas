"use client";

import { useState } from "react";
import { recentFirst } from "@/lib/diagnostics";
import { readableWarning } from "@/lib/project-health";
import type { AppEvent } from "@/lib/types";
import { usePolled } from "@/lib/use-polled";
import { panel, Warnings } from "./detail";
import { ErrorPanel, LoadingPanel } from "./ui-state";

const dateTime = new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "medium" });
const cell = "px-4 py-3 text-left font-medium";

/** Kubernetes events of an app or of a project. */
export function EventsView({ url }: { url: string }) {
  const { data, error, loading, reload } = usePolled<{ events?: AppEvent[]; warnings?: string[] }>(
    url,
    "Les événements n’ont pas pu être chargés.",
    15_000
  );
  const [warningsOnly, setWarningsOnly] = useState(false);

  if (!data) return error ? <ErrorPanel message={error} onRetry={reload} /> : <LoadingPanel message="Lecture des événements…" />;

  const all = data.events ?? [];
  const events = recentFirst(warningsOnly ? all.filter((event) => event.type === "Warning") : all);
  const warnings = (data.warnings ?? []).map(readableWarning);
  const unavailable = warnings.length > 0;
  if (error) warnings.push("La dernière actualisation a échoué : cette liste peut être périmée.");

  return (
    <div className="space-y-4">
      <Warnings items={warnings} />

      <div className={`overflow-hidden ${panel}`}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] px-4 py-3 text-sm text-[var(--color-text-muted)]">
          <span>
            {loading ? "Actualisation…" : "Actualisé toutes les 15 s"} · {events.length} événement{events.length > 1 ? "s" : ""}
          </span>
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={warningsOnly}
              onChange={(event) => setWarningsOnly(event.target.checked)}
              className="h-4 w-4 accent-[var(--color-accent)]"
            />
            Avertissements seulement
          </label>
        </div>
        <div className="overflow-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-[var(--color-bg)] text-[var(--color-text-muted)]">
              <tr>
                <th className={cell}>Date</th>
                <th className={cell}>Type</th>
                <th className={cell}>Motif</th>
                <th className={cell}>Objet</th>
                <th className={cell}>Message</th>
              </tr>
            </thead>
            <tbody>
              {events.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-[var(--color-text-muted)]">
                    {unavailable
                      ? "Les événements ne sont pas disponibles."
                      : warningsOnly && all.length > 0
                        ? "Aucun avertissement."
                        : "Aucun événement récent. Kubernetes les efface au bout d’une heure par défaut."}
                  </td>
                </tr>
              ) : (
                events.map((event, index) => (
                  <tr
                    key={`${event.lastTimestamp}-${event.reason}-${index}`}
                    className="border-t border-[var(--color-border)] align-top hover:bg-[var(--color-bg)]/60"
                  >
                    <td className="whitespace-nowrap px-4 py-3 tabular-nums text-[var(--color-text-muted)]">
                      {event.lastTimestamp ? dateTime.format(new Date(event.lastTimestamp)) : "—"}
                      {(event.count ?? 1) > 1 && <div className="text-xs">{event.count} fois</div>}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${
                          event.type === "Warning"
                            ? "border-amber-500/20 bg-amber-500/15 text-amber-300"
                            : "border-emerald-500/20 bg-emerald-500/15 text-emerald-300"
                        }`}
                      >
                        {event.type === "Warning" ? "Avertissement" : "Normal"}
                      </span>
                    </td>
                    <td className="px-4 py-3">{event.reason ?? "—"}</td>
                    <td className="px-4 py-3 text-[var(--color-text-muted)] [overflow-wrap:anywhere]">
                      {[event.involvedObject?.kind, event.involvedObject?.name].filter(Boolean).join("/") || "—"}
                    </td>
                    <td className="px-4 py-3 [overflow-wrap:anywhere]">{event.message ?? "—"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
