"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { buildMessage, canStartDeploy } from "@/lib/diagnostics";
import { appHealth, readableWarning } from "@/lib/project-health";
import type { AppBuildStatusPayload, AppInfo, AppRevisionsPayload, LiveDeployment, LivePod } from "@/lib/types";
import { canAccessUiAction } from "@/lib/ui-permissions";
import { useAppAction, type AppAction } from "@/lib/use-app-action";
import { usePolled } from "@/lib/use-polled";
import { BuildOutputPanel } from "./build-output-panel";
import { DeploymentPipeline } from "./deployment-pipeline";
import { panel, primaryButton, secondaryButton, sectionTitle, Warnings } from "./detail";
import { Dialog } from "./dialog";
import { OperationSummary } from "./operation-summary";
import { RevisionList } from "./revision-list";
import { ErrorPanel, LoadingPanel } from "./ui-state";

type Tab = "cluster" | "revisions" | "output";

const TABS: { key: Tab; label: string }[] = [
  { key: "cluster", label: "État du cluster" },
  { key: "revisions", label: "Versions" },
  { key: "output", label: "Sortie de construction" },
];

const SOURCES: Record<string, string> = { git: "dépôt Git", image: "image", local: "dossier local", unknown: "inconnue" };
const BUILDS: Record<string, string> = {
  not_started: "pas encore lancée",
  pending: "en attente",
  running: "en cours",
  succeeded: "réussie",
  failed: "échouée",
  not_required: "sans objet",
  unknown: "inconnue",
};

const CONFIRM: Partial<Record<AppAction, { title: string; text: string; button: string }>> = {
  restart: {
    title: "Redémarrer l’application ?",
    text: "Ses pods sont remplacés un par un, avec la même version. Une application qui n’a qu’une instance peut être coupée un court moment.",
    button: "Redémarrer",
  },
  refresh: {
    title: "Redéployer et redémarrer l’application ?",
    text: "Le contrat est appliqué de nouveau, puis les pods sont remplacés même si rien n’a changé.",
    button: "Redéployer et redémarrer",
  },
};

export function DeploymentsView({ projectName, appName }: { projectName: string; appName: string }) {
  const { data: session } = useSession();
  const [tab, setTab] = useState<Tab>("cluster");
  const [asked, setAsked] = useState<AppAction | null>(null);
  const { data: app, error, reload } = usePolled<AppInfo>(
    `/api/apps/${appName}`,
    "L’application n’a pas pu être chargée."
  );
  const { data: build, reload: reloadBuild } = usePolled<AppBuildStatusPayload>(`/api/apps/${appName}/build`, "");
  const revisions = usePolled<AppRevisionsPayload>(
    `/api/apps/${appName}/revisions`,
    "Les versions n’ont pas pu être chargées.",
    30_000
  );
  const { run, requesting, summary } = useAppAction(appName, () => {
    reload();
    reloadBuild();
    revisions.reload();
  });

  const [output, setOutput] = useState<string | null>(null);
  const operationStatus = summary.operation?.operationStatus;
  useEffect(() => {
    setOutput(sessionStorage.getItem(`deploy-output:${appName}`));
  }, [appName, operationStatus]);

  if (!app) return error ? <ErrorPanel message={error} onRetry={reload} /> : <LoadingPanel message="Lecture des déploiements…" />;

  const { state } = appHealth(app);
  const { deployments, pods } = app.live;
  const ready = deployments.reduce((sum, item) => sum + (item.readyReplicas ?? 0), 0);
  const replicas = deployments.reduce((sum, item) => sum + (item.replicas ?? 0), 0);
  const blocked = !canStartDeploy(build);
  const canDeploy = canAccessUiAction("deploy", session?.roles);
  const canRestart = canAccessUiAction("restart", session?.roles);
  const warnings = [...app.warnings, ...(build?.status === "unknown" ? (build.warnings ?? []) : [])].map(readableWarning);
  if (error) warnings.push("La dernière actualisation a échoué : ces informations peuvent être périmées.");
  const confirm = asked && CONFIRM[asked];
  const chip = "rounded-full border border-[var(--color-border)] bg-[var(--color-bg)] px-2 py-1";

  return (
    <div className="space-y-6">
      <DeploymentPipeline
        sourceType={build?.sourceType}
        buildRequired={build?.buildRequired ?? false}
        buildStatus={build?.status ?? "unknown"}
        deployStatus={state === "idle" ? "unknown" : state}
        totalReplicas={replicas}
        readyReplicas={ready}
        imageConfigured={build ? build.imageConfigured : true}
        imagePlaceholder={build?.imagePlaceholder}
        deployable={build ? build.deployable : true}
        activeAction={summary.action}
        operationStatus={operationStatus ?? (requesting ? "request_sent" : undefined)}
      />

      <div className={`p-4 ${panel}`}>
        <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
          <div className="space-y-2">
            <h2 className={sectionTitle}>Livraison</h2>
            <p className="text-sm">{buildMessage(build) ?? "Lecture de la source de l’application…"}</p>
            {build && (
              <div className="flex flex-wrap gap-2 text-xs text-[var(--color-text-muted)]">
                <span className={chip}>source : {SOURCES[build.sourceType ?? "unknown"] ?? build.sourceType}</span>
                {build.sourceType === "git" && (
                  <span className={chip}>construction : {BUILDS[build.status] ?? build.status}</span>
                )}
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {canDeploy && (
              <button type="button" onClick={() => run("deploy")} disabled={requesting || blocked} className={primaryButton}>
                {deployments.length > 0 ? "Redéployer" : "Déployer"}
              </button>
            )}
            {canRestart && deployments.length > 0 && (
              <button type="button" onClick={() => setAsked("restart")} disabled={requesting} className={secondaryButton}>
                Redémarrer
              </button>
            )}
            {canDeploy && deployments.length > 0 && (
              <button type="button" onClick={() => setAsked("refresh")} disabled={requesting || blocked} className={secondaryButton}>
                Redéployer et redémarrer
              </button>
            )}
          </div>
        </div>
      </div>

      <OperationSummary {...summary} />
      <Warnings items={warnings} />

      <div className="flex gap-1 overflow-x-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-1 shadow-[var(--shadow-sm)]">
        {TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            aria-pressed={tab === item.key}
            onClick={() => setTab(item.key)}
            className={`shrink-0 cursor-pointer rounded-lg px-4 py-2.5 text-sm font-medium transition-colors ${
              tab === item.key
                ? "bg-[var(--color-accent)]/15 text-[var(--color-accent)]"
                : "text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
            }`}
          >
            {item.label}
          </button>
        ))}
        <Link
          href={`/projects/${projectName}/apps/${appName}/logs`}
          className="ml-auto shrink-0 rounded-lg px-4 py-2.5 text-sm font-medium text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
        >
          Lire les logs →
        </Link>
      </div>

      {tab === "cluster" ? (
        <ClusterStatus deployments={deployments} pods={pods} totalReady={ready} totalReplicas={replicas} deployable={!blocked} />
      ) : tab === "revisions" ? (
        <RevisionList
          revisions={revisions.data?.revisions}
          error={revisions.error}
          busy={requesting}
          onRestore={canDeploy ? (revision) => run("rollback", { revision }) : undefined}
        />
      ) : (
        <BuildOutputPanel output={output} buildStatus={build?.status ?? "unknown"} />
      )}

      <Dialog open={Boolean(confirm)} title={confirm?.title ?? ""} onClose={() => setAsked(null)}>
        <p className="mt-3 text-sm text-[var(--color-text-muted)]">{confirm?.text}</p>
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <button type="button" onClick={() => setAsked(null)} className={secondaryButton}>
            Annuler
          </button>
          <button
            type="button"
            className={primaryButton}
            onClick={() => {
              if (asked) run(asked);
              setAsked(null);
            }}
          >
            {confirm?.button}
          </button>
        </div>
      </Dialog>
    </div>
  );
}

function ClusterStatus({
  deployments,
  pods,
  totalReady,
  totalReplicas,
  deployable,
}: {
  deployments: LiveDeployment[];
  pods: LivePod[];
  totalReady: number;
  totalReplicas: number;
  deployable: boolean;
}) {
  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-sm)]">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-xs uppercase tracking-wide text-[var(--color-text-muted)]">
              État du déploiement
            </div>
            <div className="mt-1 text-sm">
              <span className="font-semibold">{totalReady}/{totalReplicas}</span>{" "}
              <span className="text-[var(--color-text-muted)]">instances prêtes</span>
            </div>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
              !deployable
                ? "border-red-500/20 bg-red-500/10 text-red-300"
                : totalReady === totalReplicas && totalReplicas > 0
                  ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-300"
                  : totalReplicas > 0
                    ? "border-amber-500/20 bg-amber-500/10 text-amber-300"
                    : "border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text-muted)]"
            }`}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-current" />
            {!deployable
              ? "Non déployable"
              : totalReady === totalReplicas && totalReplicas > 0
                ? "En ligne"
                : totalReplicas > 0
                  ? "En cours"
                  : "Non déployé"}
          </span>
        </div>
        <p className="mt-2 text-xs text-[var(--color-text-muted)]">
          Actualisé toutes les 10 s
        </p>
      </div>

      <div className="space-y-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
          Déploiements ({deployments.length})
        </h2>
        {deployments.length === 0 ? (
          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 text-center text-sm text-[var(--color-text-muted)] shadow-[var(--shadow-sm)]">
            {deployable
              ? "Aucun déploiement. Déployez l’application pour créer ses ressources."
              : "Aucun déploiement possible sans une image valide."}
          </div>
        ) : (
          deployments.map((d) => {
            const pct = d.replicas ? (d.readyReplicas / d.replicas) * 100 : 0;
            const healthy = d.readyReplicas === d.replicas;
            return (
              <div
                key={d.name}
                className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-sm)]"
              >
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-mono text-sm">{d.name}</span>
                  <span className={`text-sm font-medium ${healthy ? "text-emerald-300" : "text-amber-300"}`}>
                    {d.readyReplicas}/{d.replicas} prêtes
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-[var(--color-bg)]">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      healthy ? "bg-emerald-500" : "bg-amber-500"
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <div className="mt-2 flex gap-4 text-xs text-[var(--color-text-muted)]">
                  {d.image && <span className="truncate font-mono">{d.image}</span>}
                  <span className="shrink-0">à jour : {d.updatedReplicas ?? 0}</span>
                  <span className="shrink-0">disponibles : {d.availableReplicas ?? 0}</span>
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="space-y-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
          Pods ({pods.length})
        </h2>
        {pods.length === 0 ? (
          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 text-center text-sm text-[var(--color-text-muted)] shadow-[var(--shadow-sm)]">
            Aucun pod.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-sm)]">
            <table className="w-full text-sm">
              <thead className="bg-[var(--color-bg)] text-[var(--color-text-muted)]">
                <tr>
                  <th className="px-4 py-2.5 text-left font-medium">Pod</th>
                  <th className="px-4 py-2.5 text-left font-medium">Phase</th>
                  <th className="px-4 py-2.5 text-left font-medium">Prêts</th>
                  <th className="px-4 py-2.5 text-left font-medium">Redémarrages</th>
                  <th className="px-4 py-2.5 text-left font-medium">Serveur</th>
                </tr>
              </thead>
              <tbody>
                {pods.map((p) => (
                  <tr key={p.name} className="border-t border-[var(--color-border)]">
                    <td className="px-4 py-2.5 font-mono text-xs">{p.name}</td>
                    <td className="px-4 py-2.5">
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className={`h-2 w-2 rounded-full ${
                            p.phase === "Running" && !p.waitingReason
                              ? "bg-emerald-500"
                              : p.phase === "Pending"
                                ? "bg-amber-500 animate-pulse"
                                : "bg-red-500"
                          }`}
                        />
                        {p.waitingReason ?? p.phase}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-[var(--color-text-muted)]">
                      {p.readyContainers}/{p.totalContainers}
                    </td>
                    <td className="px-4 py-2.5 text-[var(--color-text-muted)]">
                      {p.restartCount}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-[var(--color-text-muted)]">
                      {p.nodeName ?? "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
