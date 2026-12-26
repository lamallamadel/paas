"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { LiveDeployment, ProjectInfo } from "@/lib/types";
import { appState, describeIssue, projectState, readableWarning } from "@/lib/project-health";
import { extractOperationSummary, type OperationSummaryInfo } from "@/lib/operation-result";
import { OperationSummary } from "./operation-summary";
import { panel } from "./project-list";
import { HealthText, StatusText } from "./status-text";

const SERVICE_NAMES: Record<string, string> = {
  postgres: "PostgreSQL",
  redis: "Redis",
  minio: "MinIO",
  nats: "NATS",
  keycloak: "Keycloak",
};

const SERVICE_MODES: Record<string, string> = { shared: "Partagé", dedicated: "Dédié" };

const row = "flex items-center justify-between gap-4 px-5 py-3.5 text-sm";
const rowLink = `${row} transition-colors hover:bg-[var(--color-surface-hover)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--color-primary)]`;

export function ProjectOverview({ initialProject }: { initialProject: ProjectInfo }) {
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
  const services = Object.entries(project.services ?? {}).filter(([, mode]) => mode !== "none");
  const deployments = project.live?.deployments ?? [];
  const pods = project.live?.pods ?? [];
  const others = deployments.filter((deployment) => !apps.includes(deployment.name));
  const ready = deployments.reduce((sum, d) => sum + (d.readyReplicas ?? 0), 0);
  const replicas = deployments.reduce((sum, d) => sum + (d.replicas ?? 0), 0);
  const issue = describeIssue(project);
  const issues = project.warnings.length > 0 ? [...new Set(project.warnings.map(readableWarning))] : issue ? [issue] : [];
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
        <button
          type="button"
          onClick={deploy}
          disabled={deploying}
          className="min-h-11 cursor-pointer rounded-lg bg-[var(--color-primary)] px-5 text-sm font-semibold text-[var(--color-text-inverse)] transition-colors hover:bg-[var(--color-primary-hover)] disabled:cursor-default disabled:opacity-60"
        >
          {deploying ? "Envoi…" : deployments.length === 0 ? "Déployer" : "Redéployer"}
        </button>
      </div>

      {issues.length > 0 && (
        <div className={`px-5 py-4 text-sm ${panel}`}>
          <h2 className="text-sm font-semibold">À vérifier</h2>
          <ul className="mt-2 space-y-1">
            {issues.map((text) => (
              <li key={text} className="[overflow-wrap:anywhere]">
                {text}
              </li>
            ))}
          </ul>
        </div>
      )}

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
            {apps.map((name) => {
              const app = appState(project, name);
              return (
                <li key={name}>
                  <Link href={`/projects/${project.name}/apps/${name}`} className={rowLink}>
                    <span className="min-w-0 truncate text-[15px] font-medium">{name}</span>
                    <span className="flex shrink-0 items-center gap-4">
                      {app.replicas && <Replicas value={app.replicas} />}
                      <span className="w-28">
                        <HealthText state={app.state} />
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </Section>

          <Section title="Services" href={`/projects/${project.name}/services`} empty={services.length === 0 && "Aucun service rattaché à ce projet."}>
            {services.map(([name, mode]) => (
              <li key={name}>
                <Link href={`/projects/${project.name}/services/${name}`} className={rowLink}>
                  <span className="text-[15px] font-medium">{SERVICE_NAMES[name] ?? name}</span>
                  <span className="text-[var(--color-text-muted)]">{SERVICE_MODES[mode] ?? mode}</span>
                </Link>
              </li>
            ))}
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

          {pods.length > 0 && (
            <Section title="Pods">
              {pods.map((pod) => {
                const healthy = pod.phase === "Running" && pod.readyContainers === pod.totalContainers;
                return (
                  <li key={pod.name} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-3.5 text-sm">
                    <span className="min-w-0 font-mono text-[13px] [overflow-wrap:anywhere]">{pod.name}</span>
                    <span className="flex items-center gap-4">
                      {pod.restartCount > 0 && (
                        <span className="whitespace-nowrap text-[var(--color-text-muted)]">
                          {pod.restartCount} redémarrage{pod.restartCount > 1 ? "s" : ""}
                        </span>
                      )}
                      <StatusText tone={healthy ? "ok" : pod.phase === "Failed" || pod.waitingReason ? "error" : "attention"}>
                        {healthy ? "Prêt" : pod.waitingReason || pod.phase}
                      </StatusText>
                    </span>
                  </li>
                );
              })}
            </Section>
          )}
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

function Replicas({ value }: { value: string }) {
  return (
    <span className="tabular-nums text-[var(--color-text-muted)]" title="Instances prêtes / demandées">
      {value}
    </span>
  );
}

function Section({
  title,
  href,
  empty,
  children,
}: {
  title: string;
  href?: string;
  empty?: string | false;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={title}>
      <div className="flex items-baseline justify-between gap-4 pb-3">
        <h2 className="text-base font-semibold">{title}</h2>
        {href && (
          <Link href={href} className="text-sm text-[var(--color-primary)] hover:underline">
            Gérer
            <span className="sr-only"> : {title}</span>
          </Link>
        )}
      </div>
      {empty ? (
        <p className={`px-5 py-4 text-sm text-[var(--color-text-muted)] ${panel}`}>{empty}</p>
      ) : (
        <ul className={`divide-y divide-[var(--color-border)] ${panel}`}>{children}</ul>
      )}
    </section>
  );
}

function Details({ title, rows }: { title: string; rows: Array<[string, string]> }) {
  return (
    <section aria-label={title}>
      <h2 className="pb-2 text-base font-semibold">{title}</h2>
      <dl className="divide-y divide-[var(--color-border)]">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4 py-3 text-sm">
            <dt className="shrink-0 text-[var(--color-text-muted)]">{label}</dt>
            <dd className="min-w-0 text-right [overflow-wrap:anywhere]">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
