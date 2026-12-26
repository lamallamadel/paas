"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import { ExternalLink } from "lucide-react";
import { extractOperationSummary, isPendingOperation, type OperationSummaryInfo } from "@/lib/operation-result";
import { appHealth, readableWarning } from "@/lib/project-health";
import type { AppInfo } from "@/lib/types";
import { canAccessUiAction } from "@/lib/ui-permissions";
import { Details, Issues, PodList, primaryButton, secondaryButton } from "./detail";
import { OperationSummary } from "./operation-summary";
import { HealthText } from "./status-text";

type Action = "deploy" | "restart";

const FAILURES: Record<Action, string> = {
  deploy: "Le déploiement a échoué.",
  restart: "Le redémarrage a échoué.",
};

export function AppOverview({
  app,
  stale,
  onChanged,
}: {
  app: AppInfo;
  stale: boolean;
  onChanged: () => void;
}) {
  const { data: session } = useSession();
  const [action, setAction] = useState<Action>("deploy");
  const [requesting, setRequesting] = useState(false);
  const [operation, setOperation] = useState<OperationSummaryInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(next: Action) {
    setAction(next);
    setRequesting(true);
    setOperation(null);
    setError(null);
    try {
      const response = await fetch(`/api/apps/${app.name}/${next}`, { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      const accepted = extractOperationSummary(data);
      setOperation(accepted);
      // The deployments page shows this output.
      if (data.output) sessionStorage.setItem(`deploy-output:${app.name}`, data.output);
      if (!isPendingOperation(accepted)) onChanged();
    } catch (err) {
      setError((err instanceof Error && err.message) || FAILURES[next]);
    } finally {
      setRequesting(false);
    }
  }

  const health = appHealth(app);
  const deployed = app.live.deployments.length > 0;
  const issues = [...(health.issue ? [health.issue] : []), ...app.warnings.map(readableWarning)];
  if (stale) issues.push("La dernière actualisation a échoué : ces informations peuvent être périmées.");
  const liveImage = app.live.deployments.find((item) => item.name === app.name)?.image;
  const limits = app.resources?.limits;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[28px] font-semibold leading-tight [overflow-wrap:anywhere]">{app.name}</h1>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-[var(--color-text-muted)]">
            <span className="text-[var(--color-text)]">
              <HealthText state={health.state} />
            </span>
            {health.replicas && <span>{health.replicas.replace("/", " sur ")} instances prêtes</span>}
            {app.url && (
              <a
                href={app.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-[var(--color-primary)] hover:underline"
              >
                {app.ingress?.host ?? app.url}
                <ExternalLink aria-hidden="true" size={14} />
              </a>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-3">
          {deployed && canAccessUiAction("restart", session?.roles) && (
            <button type="button" onClick={() => run("restart")} disabled={requesting} className={secondaryButton}>
              Redémarrer
            </button>
          )}
          {canAccessUiAction("deploy", session?.roles) && (
            <button type="button" onClick={() => run("deploy")} disabled={requesting} className={primaryButton}>
              {deployed ? "Redéployer" : "Déployer"}
            </button>
          )}
        </div>
      </div>

      <Issues items={issues} />

      <OperationSummary
        operation={operation}
        action={action}
        target={app.name}
        requesting={requesting}
        error={error}
        onSucceeded={onChanged}
      />

      <div className="grid gap-10 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-10">
          <PodList pods={app.live.pods} />
          <Details
            title="Image"
            rows={[
              ["Dans le contrat", <code key="contract" className="text-[13px]">{app.image}</code>],
              [
                "Dans le cluster",
                liveImage && liveImage !== app.image && <code key="live" className="text-[13px]">{liveImage}</code>,
              ],
            ]}
          />
        </div>
        <div className="grid min-w-0 content-start gap-10 md:grid-cols-2 xl:grid-cols-1">
          <Details
            title="Configuration"
            rows={[
              ["Instances demandées", app.replicas ?? 1],
              ["Port", app.port],
              ["Contrôle de santé", app.healthPath],
              ["Limite CPU", limits?.cpu],
              ["Limite mémoire", limits?.memory],
            ]}
          />
          <Details
            title="Informations"
            rows={[
              ["Namespace", app.namespace],
              ["Contrat", app.contract.split("/").pop()],
            ]}
          />
        </div>
      </div>
    </div>
  );
}
