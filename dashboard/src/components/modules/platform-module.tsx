import { describeBackup, restartableDeployments, type PlatformModule as Module } from "@/lib/platform";
import { readableWarning } from "@/lib/project-health";
import type { Deployment } from "../operator-insights";
import { FederatedModuleCard } from "./_shared/federated-module-card";

const box = "rounded-lg bg-[var(--color-bg)] p-3 text-sm";
const boxTitle = "mb-2 text-[11px] uppercase tracking-wide text-[var(--color-text-muted)]";
const muted = "text-[var(--color-text-muted)]";
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count > 1 ? many : one}`;

export function PlatformModuleCard({
  label,
  description,
  module,
  busy,
  onRestart,
}: {
  label: string;
  description: string;
  module?: Module;
  busy: boolean;
  onRestart?: (deployment: Deployment) => void;
}) {
  const { pods = [], pvc = [], routes = [], backups, warnings = [] } = module ?? {};
  const ready = pods.filter(
    (pod) => pod.phase === "Running" && pod.totalContainers > 0 && pod.readyContainers >= pod.totalContainers
  ).length;
  const restarts = pods.reduce((sum, pod) => sum + pod.restartCount, 0);
  const problems = [...new Set(warnings.map((warning) => readableWarning(warning.replace(/^\w+: /, ""))))];
  const deployments = onRestart ? restartableDeployments(pods) : [];

  return (
    <FederatedModuleCard title={label} status={module?.status} summary={description}>
      {problems.map((problem) => (
        <p
          key={problem}
          className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-300 [overflow-wrap:anywhere]"
        >
          {problem}
        </p>
      ))}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className={box}>
          <div className={boxTitle}>Exécution</div>
          <div className="text-xl font-semibold">
            {ready}/{pods.length}
          </div>
          <div className={`mt-1 text-xs ${muted}`}>pods prêts · {plural(restarts, "redémarrage")}</div>
        </div>
        {routes.length > 0 || pvc.length === 0 ? (
          <div className={box}>
            <div className={boxTitle}>Adresses exposées</div>
            <div className="text-xl font-semibold">{new Set(routes.map(({ host }) => host)).size}</div>
            <div className={`mt-1 text-xs ${muted}`}>{plural(routes.length, "route")}</div>
          </div>
        ) : (
          <div className={box}>
            <div className={boxTitle}>Stockage</div>
            <div className="text-xl font-semibold">
              {pvc.filter(({ status }) => status === "Bound").length}/{pvc.length}
            </div>
            <div className={`mt-1 text-xs ${muted}`}>
              volumes attachés · {pvc.map(({ storage }) => storage).filter(Boolean).join(", ")}
            </div>
          </div>
        )}
      </div>

      {pods.length > 0 && (
        <div className={box}>
          <div className={boxTitle}>Pods</div>
          <ul className="space-y-1.5">
            {pods.map((pod) => {
              const up = pod.phase === "Running" && pod.totalContainers > 0 && pod.readyContainers >= pod.totalContainers;
              return (
                <li key={`${pod.namespace}/${pod.name}`} className="flex items-center justify-between gap-3">
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      aria-hidden="true"
                      className={`h-2 w-2 shrink-0 rounded-full ${up ? "bg-emerald-500" : pod.waitingReason || pod.phase === "Failed" ? "bg-red-500" : "bg-amber-500"}`}
                    />
                    <span className="truncate font-mono text-xs" title={pod.name}>
                      {pod.name}
                    </span>
                  </span>
                  <span className={`shrink-0 text-xs ${muted}`}>
                    {up ? (pod.node ?? "prêt") : (pod.waitingReason ?? "pas encore prêt")}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {backups && (
        <div className={box}>
          <div className={boxTitle}>Sauvegardes</div>
          {backups.length === 0 ? (
            <p className={muted}>Aucune base n’est sauvegardée.</p>
          ) : (
            <ul className="space-y-1.5">
              {backups.map((backup) => {
                const { database, tone, label: when } = describeBackup(backup);
                return (
                  <li key={`${backup.namespace}/${backup.name}`} className="flex items-center justify-between gap-3">
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        aria-hidden="true"
                        className={`h-2 w-2 shrink-0 rounded-full ${tone === "ok" ? "bg-emerald-500" : tone === "error" ? "bg-red-500" : "bg-zinc-400"}`}
                      />
                      <span className="min-w-0 [overflow-wrap:anywhere]">{database}</span>
                    </span>
                    <span className={`shrink-0 text-right text-xs ${muted}`}>{when}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {routes.length > 0 && (
        <div className={box}>
          <div className={boxTitle}>Routes</div>
          <ul className="space-y-1.5">
            {routes.map((route) => (
              <li
                key={`${route.namespace}/${route.ingress}/${route.host}${route.path}`}
                className="flex items-center justify-between gap-3"
              >
                <span className="min-w-0 truncate font-mono text-xs">
                  {route.host ?? "toutes les adresses"}
                  {route.path !== "/" && route.path}
                </span>
                <span className={`shrink-0 text-xs ${muted}`}>
                  {route.service ?? "service inconnu"}
                  {route.servicePort ? `:${route.servicePort}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {onRestart && deployments.length > 0 && (
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          {deployments.map((deployment) => (
            <button
              key={deployment.name}
              type="button"
              disabled={busy}
              onClick={() => onRestart(deployment)}
              className="cursor-pointer rounded-lg border border-[var(--color-border)] px-3 py-1.5 text-xs font-medium text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              Redémarrer {deployment.name}
            </button>
          ))}
        </div>
      )}
    </FederatedModuleCard>
  );
}
