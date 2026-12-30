"use client";

import { useSession } from "next-auth/react";
import { ExternalLink } from "lucide-react";
import { imageRows } from "@/lib/app-images";
import { appHealth, readableWarning } from "@/lib/project-health";
import type { AppInfo } from "@/lib/types";
import { canAccessUiAction } from "@/lib/ui-permissions";
import { useAppAction } from "@/lib/use-app-action";
import { AppServices } from "./app-services";
import { Details, Issues, PodList, primaryButton, secondaryButton } from "./detail";
import { OperationSummary } from "./operation-summary";
import { HealthText } from "./status-text";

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
  const { run, requesting, summary } = useAppAction(app.name, onChanged);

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

      <OperationSummary {...summary} />

      <div className="grid gap-10 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-10">
          <AppServices appName={app.name} />
          <PodList pods={app.live.pods} />
          <Details
            title="Image"
            rows={imageRows(app.image, liveImage).map(([label, image]) => [
              label,
              <code key={label} className="text-[13px]">{image}</code>,
            ])}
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
