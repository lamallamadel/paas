import { restartableDeployments, type PlatformModule } from "@/lib/platform";

export type Deployment = { name: string; namespace: string };

const LEVELS = {
  error: { row: "border-red-500/25 bg-red-500/10 text-red-300", dot: "bg-red-300", text: "est en panne : à examiner tout de suite" },
  warn: { row: "border-amber-500/25 bg-amber-500/10 text-amber-300", dot: "bg-amber-300", text: "est dégradé : à vérifier" },
  unknown: { row: "border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text-muted)]", dot: "bg-zinc-400", text: "ne donne pas son état" },
};

/** What to look at, with the restarts that the user may ask for. */
export function OperatorInsights({
  modules,
  busy,
  onRestart,
}: {
  modules: Array<PlatformModule & { name: string; label: string }>;
  busy: boolean;
  onRestart?: (deployment: Deployment) => void;
}) {
  const insights = modules.flatMap((module) => (module.status === "ok" ? [] : [{ ...module, ...LEVELS[module.status] }]));

  return (
    <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 text-[var(--color-text)] shadow-[var(--shadow-sm)]">
      <div className="mb-3">
        <div className="text-ui-section">Aide à la décision</div>
        <h2 className="mt-1 text-lg font-semibold">Conseils</h2>
      </div>

      <div className="space-y-2 text-sm">
        {insights.length === 0 && (
          <div className="flex items-center gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3 text-emerald-300">
            <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-300" />
            {modules.length === 0 ? "Vérification en cours…" : "Rien à signaler"}
          </div>
        )}
        {insights.map(({ name, label, status, pods, row, dot, text }) => (
          <div key={name} className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 ${row}`}>
            <div className="flex min-w-0 items-center gap-3">
              <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-full ${dot}`} />
              <span>
                <strong className="font-semibold">{label}</strong> {text}
              </span>
            </div>
            {onRestart && status !== "unknown" && (
              <div className="flex flex-wrap gap-2">
                {restartableDeployments(pods ?? []).map((deployment) => (
                  <button
                    key={deployment.name}
                    type="button"
                    onClick={() => onRestart(deployment)}
                    disabled={busy}
                    className="shrink-0 cursor-pointer rounded-full border border-current/30 bg-black/10 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Redémarrer {deployment.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
