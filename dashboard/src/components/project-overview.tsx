"use client";

import { useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { extractOperationSummary, type OperationSummaryInfo } from "@/lib/operation-result";
import { canPerformAction } from "@/lib/permissions";
import { appState, projectState, readableWarning } from "@/lib/project-health";
import type { ProjectInfo } from "@/lib/types";
import { panel, sectionTitle, SERVICE_MODES, SERVICES, Warnings } from "./detail";
import { OperationSummary } from "./operation-summary";
import { ProjectStatusBanner } from "./project-status-banner";
import { StatusBadge } from "./status-badge";

const DOTS = {
  running: "bg-[var(--color-success)]",
  pending: "bg-[var(--color-warning)]",
  error: "bg-[var(--color-error)]",
  unknown: "bg-zinc-400",
  idle: "bg-zinc-500",
};

export function ProjectOverview({
  project,
  stale,
  onChanged,
}: {
  project: ProjectInfo;
  stale: boolean;
  onChanged: () => void;
}) {
  const { data: session } = useSession();
  const [deploying, setDeploying] = useState(false);
  const [lastOperation, setLastOperation] = useState<OperationSummaryInfo | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const serviceEntries = Object.entries(project.services || {}).filter(
    ([, mode]) => mode !== "none"
  );
  const appCount = project.apps?.length ?? 0;
  const deployments = project.live?.deployments ?? [];
  const pods = project.live?.pods ?? [];
  const totalReady = deployments.reduce((s, d) => s + (d.readyReplicas ?? 0), 0);
  const totalReplicas = deployments.reduce((s, d) => s + (d.replicas ?? 0), 0);

  const state = projectState(project);
  const warnings = (project.warnings ?? []).map(readableWarning);
  if (stale) warnings.push("La dernière actualisation a échoué : ces informations peuvent être périmées.");

  async function deploy() {
    setDeploying(true);
    setActionError(null);
    setLastOperation(null);
    try {
      const response = await fetch(`/api/projects/${project.name}/deploy`, { method: "POST" });
      const data = await response.json();
      const operation = extractOperationSummary(data);
      if (operation) setLastOperation(operation);
      if (!response.ok) throw new Error(data.error || "Le projet n’a pas pu être déployé.");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Le projet n’a pas pu être déployé.");
    } finally {
      setDeploying(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-3xl font-semibold tracking-tight">
              {project.displayName || project.name}
            </h1>
            <StatusBadge status={state} />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[var(--color-text-muted)]">
            <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg)] px-2 py-0.5 font-mono uppercase tracking-[0.14em]">
              {project.namespace}
            </span>
            <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg)] px-2 py-0.5 uppercase tracking-[0.14em]">
              {project.scope === "project" ? "projet" : project.scope}
            </span>
          </div>
        </div>
        {canPerformAction("project:deploy", session?.roles) && (
          <button
            type="button"
            onClick={deploy}
            disabled={deploying}
            className={`cursor-pointer rounded-lg px-4 py-2 text-sm font-medium transition-opacity disabled:cursor-not-allowed disabled:opacity-50 ${
              state === "running"
                ? "border border-[var(--color-border)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
                : state === "error" || state === "pending"
                  ? "bg-[var(--color-warning)] text-black hover:opacity-90"
                  : "bg-[var(--color-accent)] text-white hover:opacity-90"
            }`}
          >
            {deploying
              ? "Déploiement…"
              : state === "running"
                ? "Redéployer"
                : state === "error" || state === "pending"
                  ? "Réparer en redéployant"
                  : "Déployer le projet"}
          </button>
        )}
      </div>

      <ProjectStatusBanner project={project} />

      <OperationSummary
        operation={lastOperation}
        action="deploy"
        target={project.name}
        requesting={deploying}
        error={actionError}
        onSucceeded={onChanged}
        onFailed={onChanged}
      />

      {/* Stat Chips */}
      <div className="flex flex-wrap items-center gap-2">
        <StatChip
          label={`${appCount} application${appCount > 1 ? "s" : ""}`}
          variant="primary"
        />
        <StatChip
          label={`${serviceEntries.length} service${serviceEntries.length > 1 ? "s" : ""}`}
          variant="accent"
        />
        {totalReplicas > 0 && (
          <StatChip
            label={`${totalReady}/${totalReplicas} instances prêtes`}
            variant={totalReady === totalReplicas ? "success" : "warning"}
          />
        )}
        <StatChip
          label={`${pods.length} pod${pods.length > 1 ? "s" : ""}`}
          variant="default"
        />
      </div>

      {/* Warnings */}
      <Warnings items={warnings} />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {/* Identity */}
        <Card title="Identité">
          <dl className="space-y-2 text-sm">
            <Row label="Nom" value={project.name} />
            <Row label="Namespace" value={project.namespace} />
            <Row label="Portée" value={project.scope === "project" ? "projet" : project.scope} />
            <Row label="Contrat" value={project.contract} mono />
          </dl>
        </Card>

        {/* Quotas */}
        {project.quotas && (
          <Card title="Quotas">
            <dl className="space-y-2 text-sm">
              {Object.entries(project.quotas).map(([key, val]) => (
                <Row key={key} label={key} value={val} />
              ))}
            </dl>
          </Card>
        )}

        {/* Apps */}
        <Card title={`Applications (${appCount})`}>
          <div className="space-y-2">
            {project.apps?.map((appName) => {
              const { state: health, replicas } = appState(project, appName);
              return (
              <Link
                key={appName}
                href={`/projects/${project.name}/apps/${appName}`}
                className="flex items-center gap-2 rounded-lg border border-[var(--color-border)] px-3 py-2.5 text-sm hover:bg-[var(--color-surface-hover)] transition-colors"
              >
                <span aria-hidden="true" className={`inline-block h-2 w-2 rounded-full ${DOTS[health]}`} />
                <span className="font-medium">{appName}</span>
                {replicas && (
                  <span className="ml-auto text-xs text-[var(--color-text-muted)]" title="Instances prêtes / demandées">
                    {replicas}
                  </span>
                )}
              </Link>
              );
            })}
            {appCount === 0 && (
              <p className="text-sm text-[var(--color-text-muted)]">
                Aucune application dans ce projet.
              </p>
            )}
          </div>
        </Card>

        {/* Services */}
        <Card title="Services">
          {serviceEntries.length > 0 ? (
            <div className="space-y-2">
              {serviceEntries.map(([svc, mode]) => (
                <ServiceCard key={svc} project={project.name} name={svc} mode={mode as string} />
              ))}
            </div>
          ) : (
            <p className="text-sm text-[var(--color-text-muted)]">
              Aucun service géré.
            </p>
          )}
        </Card>

        {/* Deployments */}
        <Card title={`Déploiements (${deployments.length})`}>
          {deployments.length > 0 ? (
            <div className="space-y-3">
              {deployments.map((d) => (
                <div key={d.name}>
                  <div className="flex justify-between items-center text-sm mb-1">
                    <span className="font-mono text-xs">{d.name}</span>
                    <span className="text-[var(--color-text-muted)]">
                      {d.readyReplicas}/{d.replicas}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[var(--color-bg)] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        d.readyReplicas === d.replicas
                          ? "bg-[var(--color-success)]"
                          : "bg-[var(--color-warning)]"
                      }`}
                      style={{
                        width: `${d.replicas ? (d.readyReplicas / d.replicas) * 100 : 0}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-[var(--color-text-muted)]">Aucun déploiement.</p>
          )}
        </Card>

        {/* Pods */}
        <Card title={`Pods (${pods.length})`}>
          {pods.length > 0 ? (
            <div className="space-y-2">
              {pods.map((p) => (
                <div
                  key={p.name}
                  className="flex justify-between items-center text-sm"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`inline-block h-2 w-2 shrink-0 rounded-full ${
                        p.phase === "Running" && p.readyContainers === p.totalContainers
                          ? "bg-[var(--color-success)]"
                          : p.phase !== "Failed" && !p.waitingReason
                            ? "bg-[var(--color-warning)]"
                            : "bg-[var(--color-error)]"
                      }`}
                    />
                    <span className="font-mono text-xs truncate">{p.name}</span>
                  </div>
                  <span className="text-[var(--color-text-muted)] shrink-0 ml-2 text-xs">
                    {p.readyContainers}/{p.totalContainers}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-[var(--color-text-muted)]">Aucun pod.</p>
          )}
        </Card>
      </div>
    </div>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className={`p-4 ${panel}`}>
      <h2 className={`mb-3 ${sectionTitle}`}>
        {title}
      </h2>
      {children}
    </div>
  );
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex justify-between gap-3 py-1">
      <dt className="text-sm text-[var(--color-text-muted)]">{label}</dt>
      <dd className={`text-right text-sm truncate ${mono ? "font-mono text-xs" : ""}`}>
        {value}
      </dd>
    </div>
  );
}

function ServiceCard({ project, name, mode }: { project: string; name: string; mode: string }) {
  return (
    <Link
      href={`/projects/${project}/services/${name}`}
      className="flex items-center gap-3 rounded-lg border border-[var(--color-border)] px-3 py-2.5 hover:bg-[var(--color-surface-hover)] transition-colors">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[var(--color-accent)]/10 text-xs font-bold text-[var(--color-accent)]">
        {SERVICES[name]?.icon ?? name.slice(0, 2).toUpperCase()}
      </span>
      <div className="min-w-0 flex-1">
        <div className="font-medium text-sm">{SERVICES[name]?.label ?? name}</div>
      </div>
      <span
        className={`px-2 py-0.5 rounded-full text-xs font-medium border ${
          mode === "dedicated"
            ? "bg-[var(--color-primary-highlight)] text-[var(--color-primary)] border-[var(--color-primary)]/30"
            : "bg-[var(--color-accent)]/10 text-[var(--color-accent)] border-[var(--color-accent)]/20"
        }`}
      >
        {SERVICE_MODES[mode] ?? mode}
      </span>
    </Link>
  );
}

function StatChip({
  label,
  variant,
}: {
  label: string;
  variant: "primary" | "accent" | "success" | "warning" | "default";
}) {
  const styles = {
    primary:
      "bg-[var(--color-primary-highlight)] text-[var(--color-primary)] border-[var(--color-primary)]/20",
    accent:
      "bg-[var(--color-accent)]/10 text-[var(--color-accent)] border-[var(--color-accent)]/20",
    success:
      "bg-[var(--color-success-highlight)] text-[var(--color-success)] border-[var(--color-success)]/20",
    warning:
      "bg-[var(--color-warning-highlight)] text-[var(--color-warning)] border-[var(--color-warning)]/20",
    default:
      "bg-[var(--color-bg)] text-[var(--color-text-muted)] border-[var(--color-border)]",
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${styles[variant]}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}
