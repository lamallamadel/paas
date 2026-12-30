"use client";

import { doctorText } from "@/lib/diagnostics";
import { readableWarning } from "@/lib/project-health";
import type { AppDoctorPayload } from "@/lib/types";
import { usePolled } from "@/lib/use-polled";
import { panel, secondaryButton, sectionTitle, Warnings } from "./detail";
import { ErrorPanel, LoadingPanel } from "./ui-state";

const RESULTS = {
  ok: { label: "Réussi", title: "Tous les contrôles sont réussis", style: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30" },
  warn: { label: "À vérifier", title: "Certains contrôles sont à vérifier", style: "bg-amber-500/15 text-amber-300 border-amber-500/30" },
  error: { label: "Échec", title: "Au moins un contrôle a échoué", style: "bg-red-500/15 text-red-300 border-red-500/30" },
};

/** Checks the contract of an app or of a project. Runs once: each run renders the manifests. */
export function DoctorView({ url }: { url: string }) {
  const { data, error, loading, reload } = usePolled<AppDoctorPayload>(url, "Le diagnostic n’a pas pu être lancé.", 0);

  if (!data) return error ? <ErrorPanel message={error} onRetry={reload} /> : <LoadingPanel message="Contrôles en cours…" />;

  return (
    <div className="space-y-4">
      {error && <Warnings items={[`Ces résultats sont ceux du contrôle précédent : ${error}`]} />}

      <div className={`flex flex-wrap items-center justify-between gap-4 px-4 py-3 ${panel}`}>
        <div>
          <h2 className={sectionTitle}>Résultat</h2>
          <div className="mt-2 flex flex-wrap items-center gap-2" role="status">
            <StatusChip status={data.overallStatus} />
            <span className="text-sm">{(RESULTS[data.overallStatus] ?? RESULTS.warn).title}</span>
          </div>
          <p className="mt-2 text-xs text-[var(--color-text-muted)]">
            Vérifie que le contrat est déployable. L’état des pods se lit dans la vue d’ensemble.
          </p>
        </div>
        <button type="button" onClick={reload} disabled={loading} className={secondaryButton}>
          {loading ? "Contrôles en cours…" : "Relancer"}
        </button>
      </div>

      <div className="space-y-3">
        {data.steps.map((step) => {
          const { label, message } = doctorText(step);
          return (
            <div key={step.name} className={`p-4 ${panel}`}>
              <div className="flex items-center justify-between gap-3">
                <div className="font-medium">{label}</div>
                <StatusChip status={step.status} />
              </div>
              <p className="mt-2 whitespace-pre-wrap text-sm text-[var(--color-text-muted)] [overflow-wrap:anywhere]">
                {step.status === "warn" ? readableWarning(message) : message}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function StatusChip({ status }: { status: keyof typeof RESULTS }) {
  const { label, style } = RESULTS[status] ?? RESULTS.warn;
  return <span className={`inline-flex shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium ${style}`}>{label}</span>;
}
