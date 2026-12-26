"use client";

import { splitDiff, type DiffLine } from "@/lib/diff";
import { readableWarning } from "@/lib/project-health";
import type { AppDiffPayload } from "@/lib/types";
import { usePolled } from "@/lib/use-polled";
import { secondaryButton } from "./detail";
import { panel } from "./project-list";
import { ErrorPanel, LoadingPanel } from "./ui-state";

const LINES: Record<DiffLine["kind"], { sign: string; label?: string; style: string }> = {
  added: { sign: "+", label: "ajouté : ", style: "text-[var(--color-success)]" },
  removed: { sign: "−", label: "retiré : ", style: "text-[var(--color-error)]" },
  same: { sign: "", style: "text-[var(--color-text-muted)]" },
  place: { sign: "", style: "text-[var(--color-text-muted)]" },
};

/** What the next deployment of an app or of a project would change in the cluster. */
export function DiffView({ url }: { url: string }) {
  const { data, error, loading, reload } = usePolled<AppDiffPayload>(url, "La comparaison a échoué.", 0);

  if (!data) return error ? <ErrorPanel message={error} onRetry={reload} /> : <LoadingPanel message="Comparaison en cours…" />;

  const failed = data.warnings.length > 0;
  const parts = data.hasChanges && !failed ? splitDiff(data.diff) : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-semibold leading-tight">Différences</h1>
          <p className="mt-1.5 text-sm text-[var(--color-text-muted)]">
            Ce que le prochain déploiement changerait dans le cluster.
          </p>
        </div>
        <button type="button" onClick={reload} disabled={loading} className={secondaryButton}>
          {loading ? "Comparaison en cours…" : "Actualiser"}
        </button>
      </div>

      {error && (
        <p role="alert" className={`px-5 py-4 text-sm ${panel}`}>
          La comparaison affichée est la précédente : {error}
        </p>
      )}

      {failed ? (
        <div role="alert" className={`px-5 py-4 text-sm ${panel}`}>
          <p className="font-semibold">La comparaison n’a pas pu être faite</p>
          {data.warnings.map((warning) => (
            <p key={warning} className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">
              {readableWarning(warning) === "Le cluster ne répond pas" ? "Le cluster ne répond pas" : warning}
            </p>
          ))}
        </div>
      ) : !data.hasChanges ? (
        <p className={`px-5 py-4 text-sm ${panel}`}>Le cluster correspond au contrat.</p>
      ) : (
        parts.map((part, index) => (
          <section key={`${part.title}-${index}`} aria-label={part.title}>
            <h2 className="pb-3 text-base font-semibold">{part.title}</h2>
            <div
              tabIndex={0}
              role="region"
              aria-label={`Changements de ${part.title}`}
              className={`overflow-x-auto! py-3 font-mono text-[13px] leading-relaxed focus-visible:outline-2 focus-visible:outline-[var(--color-primary)] ${panel}`}
            >
              {part.lines.map((line, position) =>
                line.kind === "place" ? (
                  position > 0 && <div key={position} aria-hidden="true" className="my-2 border-t border-[var(--color-border)]" />
                ) : (
                  <div key={position} className={`flex w-max min-w-full gap-3 px-5 ${LINES[line.kind].style}`}>
                    <span aria-hidden="true" className="w-3 shrink-0 select-none">
                      {LINES[line.kind].sign}
                    </span>
                    {LINES[line.kind].label && <span className="sr-only">{LINES[line.kind].label}</span>}
                    <span className="whitespace-pre">{line.text}</span>
                  </div>
                )
              )}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
