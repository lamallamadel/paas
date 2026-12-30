"use client";

import { splitDiff, type DiffLine } from "@/lib/diff";
import { readableWarning } from "@/lib/project-health";
import type { AppDiffPayload } from "@/lib/types";
import { usePolled } from "@/lib/use-polled";
import { panel, secondaryButton, sectionTitle, Warnings } from "./detail";
import { ErrorPanel, LoadingPanel } from "./ui-state";

const LINES: Record<DiffLine["kind"], { sign: string; label?: string; style: string }> = {
  added: { sign: "+", label: "ajouté : ", style: "bg-emerald-500/10 text-emerald-300" },
  removed: { sign: "−", label: "retiré : ", style: "bg-red-500/10 text-red-300" },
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
    <div className="space-y-4">
      {error && <Warnings items={[`La comparaison affichée est la précédente : ${error}`]} />}

      <div className={`flex flex-wrap items-center justify-between gap-4 px-4 py-3 ${panel}`}>
        <div>
          <h2 className={sectionTitle}>Contrat et cluster</h2>
          <p className="mt-2 text-sm" role="status">
            {failed
              ? "La comparaison n’a pas pu être faite."
              : data.hasChanges
                ? `Le prochain déploiement changerait ${parts.length} ressource${parts.length > 1 ? "s" : ""}.`
                : "Le cluster correspond au contrat."}
          </p>
        </div>
        <button type="button" onClick={reload} disabled={loading} className={secondaryButton}>
          {loading ? "Comparaison en cours…" : "Actualiser"}
        </button>
      </div>

      <Warnings
        items={data.warnings.map((text) =>
          readableWarning(text) === "Le cluster ne répond pas" ? "Le cluster ne répond pas" : text
        )}
      />

      {parts.map((part, index) => (
        <section key={`${part.title}-${index}`} aria-label={part.title} className={`overflow-hidden ${panel}`}>
          <h3 className="border-b border-[var(--color-border)] px-4 py-3 font-mono text-sm">{part.title}</h3>
          <div
            tabIndex={0}
            role="region"
            aria-label={`Changements de ${part.title}`}
            className="overflow-x-auto bg-[var(--color-bg)] py-3 font-mono text-xs leading-relaxed"
          >
            {part.lines.map((line, position) =>
              line.kind === "place" ? (
                position > 0 && <div key={position} aria-hidden="true" className="my-2 border-t border-[var(--color-border)]" />
              ) : (
                <div key={position} className={`flex w-max min-w-full gap-3 px-4 ${LINES[line.kind].style}`}>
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
      ))}
    </div>
  );
}
