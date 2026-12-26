"use client";

import { doctorText } from "@/lib/diagnostics";
import { readableWarning } from "@/lib/project-health";
import type { AppDoctorPayload } from "@/lib/types";
import { usePolled } from "@/lib/use-polled";
import { secondaryButton } from "./detail";
import { panel } from "./project-list";
import { StatusText, type StatusTone } from "./status-text";
import { ErrorPanel, LoadingPanel } from "./ui-state";

const RESULTS: Record<string, { tone: StatusTone; label: string; title: string }> = {
  ok: { tone: "ok", label: "Réussi", title: "Tous les contrôles sont réussis" },
  warn: { tone: "attention", label: "À vérifier", title: "Certains contrôles sont à vérifier" },
  error: { tone: "error", label: "Échec", title: "Au moins un contrôle a échoué" },
};

/** Checks the contract of an app or of a project. Runs once: each run renders the manifests. */
export function DoctorView({ url }: { url: string }) {
  const { data, error, loading, reload } = usePolled<AppDoctorPayload>(url, "Le diagnostic n’a pas pu être lancé.", 0);

  if (!data) return error ? <ErrorPanel message={error} onRetry={reload} /> : <LoadingPanel message="Contrôles en cours…" />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-semibold leading-tight">Diagnostic</h1>
          <p className="mt-1.5 text-sm text-[var(--color-text-muted)]">
            Vérifie que le contrat est déployable. L’état des pods se lit dans la vue d’ensemble.
          </p>
        </div>
        <button type="button" onClick={reload} disabled={loading} className={secondaryButton}>
          {loading ? "Contrôles en cours…" : "Relancer"}
        </button>
      </div>

      {error && (
        <p role="alert" className={`px-5 py-4 text-sm ${panel}`}>
          Les résultats ci-dessous sont ceux du contrôle précédent : {error}
        </p>
      )}

      <p className="text-base font-semibold" role="status">
        {(RESULTS[data.overallStatus] ?? RESULTS.warn).title}
      </p>
      <ul className={`divide-y divide-[var(--color-border)] ${panel}`}>
        {data.steps.map((step) => {
          const { label, message } = doctorText(step);
          const result = RESULTS[step.status] ?? RESULTS.warn;
          return (
            <li key={step.name} className="px-5 py-3.5 text-sm">
              <div className="flex items-start justify-between gap-4">
                <span className="text-[15px] font-medium">{label}</span>
                <StatusText tone={result.tone}>{result.label}</StatusText>
              </div>
              <p className="mt-1 whitespace-pre-wrap text-[var(--color-text-muted)] [overflow-wrap:anywhere]">
                {step.status === "warn" ? readableWarning(message) : message}
              </p>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
