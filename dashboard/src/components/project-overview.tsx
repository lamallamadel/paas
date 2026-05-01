"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { ProjectInfo } from "@/lib/types";
import { StatusBadge } from "./status-badge";
import { ProjectStatusBanner } from "./project-status-banner";
import { extractOperationSummary, type OperationSummaryInfo } from "@/lib/operation-result";
import { OperationSummary } from "./operation-summary";

export function ProjectOverview({
  initialProject,
  readOnly = false,
}: {
  initialProject: ProjectInfo;
  readOnly?: boolean;
}) {
  const [project, setProject] = useState(initialProject);
  const [deploying, setDeploying] = useState(false);
  const [lastOperation, setLastOperation] = useState<OperationSummaryInfo | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setInterval(async () => {
      try {
        const response = await fetch(`/api/projects/${project.name}`, {
          cache: "no-store",
        });
        if (response.ok) {
          setProject(await response.json());
        }
      } catch {
        // ignore refresh errors
      }
    }, 10_000);
    return () => clearInterval(timer);
  }, [project.name]);

  const serviceEntries = Object.entries(project.services || {}).filter(
    ([, mode]) => mode !== "none"
  );
  const appCount = project.apps?.length ?? 0;
  const deployments = project.live?.deployments ?? [];
  const pods = project.live?.pods ?? [];
  const totalReady = deployments.reduce((s, d) => s + (d.readyReplicas ?? 0), 0);
  const totalReplicas = deployments.reduce((s, d) => s + (d.replicas ?? 0), 0);

  const hasPodIssue = pods.some((p) => p.phase === "Failed");
  const hasWarnings = (project.warnings?.length ?? 0) > 0;

  let projectState: "idle" | "healthy" | "degraded" | "down" = "idle";

  if (totalReplicas === 0) {
    projectState = "idle";
  } else if (hasPodIssue) {
    projectState = totalReady > 0 ? "degraded" : "down";
  } else if (hasWarnings) {
    projectState = "degraded";
  } else if (totalReady === totalReplicas) {
    projectState = "healthy";
  } else if (totalReady > 0) {
    projectState = "degraded";
  } else {
    projectState = "down";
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
            <StatusBadge status={project.status} />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[var(--color-text-muted)]">
            <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg)] px-2 py-0.5 font-mono uppercase tracking-[0.14em]">
              {project.namespace}
            </span>
            <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg)] px-2 py-0.5 uppercase tracking-[0.14em]">
              {project.scope}
            </span>
          </div>
        </div>
        {!readOnly && (
          <button
            onClick={async () => {
              setDeploying(true);
              try {
                setActionError(null);
                setLastOperation(null);
                const response = await fetch(`/api/projects/${project.name}/deploy`, {
                  method: "POST",
                });
                const data = await response.json();
                const operation = extractOperationSummary(data);
                if (operation) setLastOperation(operation);
                if (!response.ok) {
                  throw new Error(data.error || "Deploy failed");
                }
              } catch (err) {
                setActionError(err instanceof Error ? err.message : "Deploy failed");
              } finally {
                setDeploying(false);
              }
            }}
            disabled={deploying}
            className={`px-4 py-2 text-sm rounded-lg transition-opacity disabled:opacity-50 ${
              projectState === "idle"
                ? "bg-[var(--color-accent)] text-white hover:opacity-90"
                : projectState === "healthy"
                ? "border border-[var(--color-border)] text-[var(--color-text-muted)]"
                : "bg-[var(--color-warning)] text-black hover:opacity-90"
            }`}
          >
            {deploying
              ? "Deploying..."
              : projectState === "idle"
              ? "Deploy Project"
              : projectState === "healthy"
              ? "Re-deploy"
              : "Recover / Deploy"}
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
        onFailed={(operation) => {
          setActionError(operation.error || operation.operationSummary || "Deploy failed");
        }}
      />

      {actionError && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300 shadow-[var(--shadow-sm)]">
          {actionError}
        </div>
      )}

      {/* Stat Chips */}
      <div className="flex flex-wrap items-center gap-2">
        <StatChip
          label={`${appCount} App${appCount !== 1 ? "s" : ""}`}
          variant="primary"
        />
        <StatChip
          label={`${serviceEntries.length} Service${serviceEntries.length !== 1 ? "s" : ""}`}
          variant="accent"
        />
        {totalReplicas > 0 && (
          <StatChip
            label={`${totalReady}/${totalReplicas} Ready`}
            variant={totalReady === totalReplicas ? "success" : "warning"}
          />
        )}
        <StatChip
          label={`${pods.length} Pod${pods.length !== 1 ? "s" : ""}`}
          variant="default"
        />
      </div>

      {/* Warnings */}
      {project.warnings?.map((w) => (
        <div
          key={w}
          className="rounded-xl border border-amber-500/30 bg-[var(--color-warning-highlight)] px-4 py-3 text-sm text-amber-300 shadow-[var(--shadow-sm)]"
        >
          {w}
        </div>
      ))}

      <div className="grid gap-4 md:grid-cols-2">
        {/* Identity */}
        <Card title="Identity">
          <dl className="space-y-2 text-sm">
            <Row label="Name" value={project.name} />
            <Row label="Namespace" value={project.namespace} />
            <Row label="Scope" value={project.scope} />
            <Row label="Contract" value={project.contract} mono />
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
        <Card title={`Apps (${appCount})`}>
          <div className="space-y-2">
            {project.apps?.map((appName) => (
              <Link
                key={appName}
                href={`/projects/${project.name}/apps/${appName}`}
                className="flex items-center gap-2 rounded-lg border border-[var(--color-border)] px-3 py-2.5 text-sm hover:bg-[var(--color-surface-hover)] transition-colors"
              >
                <span className="inline-block h-2 w-2 rounded-full bg-[var(--color-success)]" />
                <span className="font-medium">{appName}</span>
              </Link>
            ))}
            {appCount === 0 && (
              <p className="text-sm text-[var(--color-text-muted)]">
                No apps in this project.
              </p>
            )}
          </div>
        </Card>

        {/* Services */}
        <Card title="Services">
          {serviceEntries.length > 0 ? (
            <div className="space-y-2">
              {serviceEntries.map(([svc, mode]) => (
                <ServiceCard key={svc} name={svc} mode={mode as string} />
              ))}
            </div>
          ) : (
            <p className="text-sm text-[var(--color-text-muted)]">
              No managed services configured.
            </p>
          )}
        </Card>

        {/* Deployments */}
        <Card title={`Deployments (${deployments.length})`}>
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
            <p className="text-sm text-[var(--color-text-muted)]">No deployments.</p>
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
                        p.phase === "Running"
                          ? "bg-[var(--color-success)]"
                          : p.phase === "Pending"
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
            <p className="text-sm text-[var(--color-text-muted)]">No pods.</p>
          )}
        </Card>
      </div>
    </div>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-sm)]">
      <h2 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--color-text-muted)]">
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

const SERVICE_ICONS: Record<string, string> = {
  postgres: "DB",
  redis: "CA",
  minio: "S3",
  nats: "MQ",
  keycloak: "KC",
};

function ServiceCard({ name, mode }: { name: string; mode: string }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-[var(--color-border)] px-3 py-2.5 hover:bg-[var(--color-surface-hover)] transition-colors">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[var(--color-accent)]/10 text-xs font-bold text-[var(--color-accent)]">
        {SERVICE_ICONS[name] || name.slice(0, 2).toUpperCase()}
      </span>
      <div className="min-w-0 flex-1">
        <div className="font-medium text-sm capitalize">{name}</div>
      </div>
      <span
        className={`px-2 py-0.5 rounded-full text-xs font-medium border ${
          mode === "dedicated"
            ? "bg-[var(--color-primary-highlight)] text-[var(--color-primary)] border-[var(--color-primary)]/30"
            : "bg-[var(--color-accent)]/10 text-[var(--color-accent)] border-[var(--color-accent)]/20"
        }`}
      >
        {mode}
      </span>
    </div>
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
