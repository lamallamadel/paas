"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { buildMessage, canStartDeploy } from "@/lib/diagnostics";
import { appHealth, readableWarning } from "@/lib/project-health";
import type { AppBuildStatusPayload, AppInfo, AppRevisionsPayload } from "@/lib/types";
import { canAccessUiAction } from "@/lib/ui-permissions";
import { useAppAction } from "@/lib/use-app-action";
import { usePolled } from "@/lib/use-polled";
import { DeploymentPipeline } from "./deployment-pipeline";
import { Details, Issues, PodList, primaryButton, secondaryButton } from "./detail";
import { OperationSummary } from "./operation-summary";
import { RevisionList } from "./revision-list";
import { ErrorPanel, LoadingPanel } from "./ui-state";

export function DeploymentsView({ projectName, appName }: { projectName: string; appName: string }) {
  const { data: session } = useSession();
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

  if (!app) return error ? <ErrorPanel message={error} onRetry={reload} /> : <LoadingPanel />;

  const { state } = appHealth(app);
  const deployments = app.live.deployments;
  const ready = deployments.reduce((sum, item) => sum + (item.readyReplicas ?? 0), 0);
  const replicas = deployments.reduce((sum, item) => sum + (item.replicas ?? 0), 0);
  const blocked = !canStartDeploy(build);
  const canDeploy = canAccessUiAction("deploy", session?.roles);
  const issues = [...app.warnings, ...(build?.status === "unknown" ? (build.warnings ?? []) : [])].map(readableWarning);
  if (error) issues.push("La dernière actualisation a échoué : ces informations peuvent être périmées.");

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-semibold leading-tight">Déploiements</h1>
          {build && <p className="mt-1.5 text-sm text-[var(--color-text-muted)]">{buildMessage(build)}</p>}
        </div>
        <div className="flex flex-wrap gap-3">
          {deployments.length > 0 && canAccessUiAction("restart", session?.roles) && (
            <button type="button" onClick={() => run("restart")} disabled={requesting} className={secondaryButton}>
              Redémarrer
            </button>
          )}
          {deployments.length > 0 && canDeploy && (
            <button
              type="button"
              onClick={() => run("refresh")}
              disabled={requesting || blocked}
              className={secondaryButton}
            >
              Redéployer et redémarrer
            </button>
          )}
          {canDeploy && (
            <button type="button" onClick={() => run("deploy")} disabled={requesting || blocked} className={primaryButton}>
              {deployments.length > 0 ? "Redéployer" : "Déployer"}
            </button>
          )}
        </div>
      </div>

      <Issues items={issues} />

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

      <OperationSummary {...summary} />

      <RevisionList
        revisions={revisions.data?.revisions}
        error={revisions.error}
        busy={requesting}
        onRestore={canDeploy ? (revision) => run("rollback", { revision }) : undefined}
      />

      {deployments.map((item) => (
        <Details
          key={item.name}
          title={item.name}
          rows={[
            ["Image", item.image && <code className="text-[13px]">{item.image}</code>],
            ["Instances prêtes", `${item.readyReplicas} sur ${item.replicas}`],
            ["Instances à jour", `${item.updatedReplicas ?? 0} sur ${item.replicas}`],
          ]}
        />
      ))}

      <div>
        <PodList pods={app.live.pods} />
        {app.live.pods.length > 0 && (
          <Link
            href={`/projects/${projectName}/apps/${appName}/logs`}
            className="mt-3 inline-block text-sm text-[var(--color-primary)] hover:underline"
          >
            Lire les logs
          </Link>
        )}
      </div>

      {output && (
        <section aria-label="Sortie du dernier déploiement">
          <h2 className="pb-3 text-base font-semibold">Sortie du dernier déploiement</h2>
          <pre className="max-h-[480px] overflow-auto whitespace-pre-wrap rounded-[14px] border border-[var(--color-border)] bg-[var(--color-surface)] p-5 font-mono text-[13px] leading-relaxed [overflow-wrap:anywhere]">
            {output}
          </pre>
        </section>
      )}
    </div>
  );
}
