"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import type { LiveDeployment, ProjectInfo } from "@/lib/types";
import { describeIssue, projectState, readableWarning } from "@/lib/project-health";
import { canPerformAction } from "@/lib/permissions";
import { extractOperationSummary, type OperationSummaryInfo } from "@/lib/operation-result";
import { Details, Issues, PodList, primaryButton, Replicas, row, Section } from "./detail";
import { OperationSummary } from "./operation-summary";
import { activeServices, AppRows, ServiceRows } from "./project-resources";
import { HealthText } from "./status-text";

export function ProjectOverview({ initialProject }: { initialProject: ProjectInfo }) {
  const { data: session } = useSession();
  const [project, setProject] = useState(initialProject);
  const [deploying, setDeploying] = useState(false);
  const [lastOperation, setLastOperation] = useState<OperationSummaryInfo | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setInterval(async () => {
      try {
        const response = await fetch(`/api/projects/${project.name}`, { cache: "no-store" });
        if (response.ok) setProject(await response.json());
      } catch {
        // Keep the last known state.
      }
    }, 10_000);
    return () => clearInterval(timer);
  }, [project.name]);

  async function deploy() {
    setDeploying(true);
    setActionError(null);
    setLastOperation(null);
    try {
      const response = await fetch(`/api/projects/${project.name}/deploy`, { method: "POST" });
      const data = await response.json();
      setLastOperation(extractOperationSummary(data));
      if (!response.ok) throw new Error(data.error || "Le déploiement a échoué.");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Le déploiement a échoué.");
    } finally {
      setDeploying(false);
    }
  }

  const state = projectState(project);
  const apps = project.apps ?? [];
  const services = activeServices(project);
  const deployments = project.live?.deployments ?? [];
  const pods = project.live?.pods ?? [];
  const others = deployments.filter((deployment) => !apps.includes(deployment.name));
  const ready = deployments.reduce((sum, d) => sum + (d.readyReplicas ?? 0), 0);
  const replicas = deployments.reduce((sum, d) => sum + (d.replicas ?? 0), 0);
  const issue = describeIssue(project);
  const issues = project.warnings.length > 0 ? project.warnings.map(readableWarning) : issue ? [issue] : [];
  const quotas = Object.entries(project.quotas ?? {});

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[28px] font-semibold leading-tight [overflow-wrap:anywhere]">
            {project.displayName || project.name}
          </h1>
          {project.description && (
            <p className="mt-1.5 text-[15px] text-[var(--color-text-muted)]">{project.description}</p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-[var(--color-text-muted)]">
            <span className="text-[var(--color-text)]">
              <HealthText state={state} />
            </span>
            {replicas > 0 && (
              <span>
                {ready} instance{ready > 1 ? "s" : ""} prête{ready > 1 ? "s" : ""} sur {replicas}
              </span>
            )}
          </div>
        </div>
        {canPerformAction("project:deploy", session?.roles) && (
          <button type="button" onClick={deploy} disabled={deploying} className={primaryButton}>
            {deploying ? "Envoi…" : deployments.length === 0 ? "Déployer" : "Redéployer"}
          </button>
        )}
      </div>

      <Issues items={issues} />

      <OperationSummary
        operation={lastOperation}
        action="deploy"
        target={project.name}
        requesting={deploying}
        error={actionError}
      />

      <div className="grid gap-10 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-10">
          <Section title="Applications" href={`/projects/${project.name}/apps`} empty={apps.length === 0 && "Aucune application dans ce projet."}>
            <AppRows project={project} />
          </Section>

          <Section title="Services" href={`/projects/${project.name}/services`} empty={services.length === 0 && "Aucun service rattaché à ce projet."}>
            <ServiceRows project={project} />
          </Section>

          {others.length > 0 && (
            <Section title="Autres déploiements">
              {others.map((deployment) => (
                <li key={deployment.name} className={row}>
                  <span className="min-w-0 truncate font-mono text-[13px]">{deployment.name}</span>
                  <Replicas value={replicaCount(deployment)} />
                </li>
              ))}
            </Section>
          )}

          <PodList pods={pods} />
        </div>

        <div className="grid min-w-0 content-start gap-10 md:grid-cols-2 xl:grid-cols-1">
          <Details
            title="Informations"
            rows={[
              ["Nom technique", project.name],
              ["Namespace", project.namespace],
              ["Portée", project.scope === "platform" ? "Plateforme" : "Projet"],
              ["Contrat", project.contract.split("/").pop() ?? project.contract],
            ]}
          />
          {quotas.length > 0 && <Details title="Quotas" rows={quotas} />}
        </div>
      </div>
    </div>
  );
}

function replicaCount(deployment: LiveDeployment) {
  return `${deployment.readyReplicas}/${deployment.replicas}`;
}
