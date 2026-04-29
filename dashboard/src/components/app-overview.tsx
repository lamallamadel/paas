"use client";

import { useEffect, useState } from "react";
import type { AppInfo } from "@/lib/types";
import { StatusBadge } from "./status-badge";
import { AppActions } from "./app-actions";
import { AppStatusBanner } from "./app-status-banner";

export function AppOverview({
  initialApp,
  readOnly = false,
}: {
  initialApp: AppInfo;
  readOnly?: boolean;
}) {
  const [app, setApp] = useState(initialApp);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const refresh = async () => {
      setLoading(true);
      try {
        const response = await fetch(`/api/apps/${app.name}`, { cache: "no-store" });
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.error || "Failed to refresh app");
        }
        if (active) {
          setApp(data);
          setError(null);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to refresh app");
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    const timer = window.setInterval(refresh, 10_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [app.name]);

  return (
    <div>
      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-3xl font-semibold tracking-tight">{app.name}</h1>
            <StatusBadge status={app.status} />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[var(--color-text-muted)]">
            <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg)] px-2 py-0.5 font-mono uppercase tracking-[0.14em]">
              {app.namespace}
            </span>
            <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg)] px-2 py-0.5 uppercase tracking-[0.14em]">
              {app.profile}
            </span>
          </div>
        </div>
        <div className="rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-[11px] uppercase tracking-[0.16em] text-[var(--color-text-muted)]">
          {loading ? "Refreshing..." : "Auto-refresh every 10s"}
        </div>
      </div>

      <AppStatusBanner app={app} />

      {(error || app.warnings.length > 0) && (
        <div className="mb-6 space-y-3">
          {error && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300 shadow-[var(--shadow-sm)]">
              {error}
            </div>
          )}
          {app.warnings.map((warning) => (
            <div
              key={warning}
              className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-300 shadow-[var(--shadow-sm)]"
            >
              {warning}
            </div>
          ))}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Identity">
          <InfoRow label="Image" value={app.image} mono />
          <InfoRow label="Replicas" value={String(app.replicas ?? 1)} />
          <InfoRow label="Profile" value={app.profile} />
          <InfoRow label="Scope" value={app.scope ?? "project"} />
          <InfoRow label="Contract" value={app.contract} mono />
        </Panel>

        <Panel title="Network">
          <InfoRow label="Port" value={app.port ? String(app.port) : "—"} />
          <InfoRow label="Health Path" value={app.healthPath ?? "—"} mono />
          <InfoRow label="Host" value={app.ingress?.host ?? "—"} mono />
          <InfoRow label="Ingress Class" value={app.ingress?.className ?? "—"} />
          {app.url && (
            <div className="flex items-center justify-between">
              <dt className="text-sm text-[var(--color-text-muted)]">URL</dt>
              <dd>
                <a
                  href={app.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm text-[var(--color-accent)] hover:underline"
                >
                  {app.url} ↗
                </a>
              </dd>
            </div>
          )}
        </Panel>

        <AppActions app={app} readOnly={readOnly} />

        <Panel title="Deployments">
          {app.live.deployments.length === 0 ? (
            <EmptyState label="No live deployments found" />
          ) : (
            <div className="space-y-3">
              {app.live.deployments.map((deployment) => (
                <div key={deployment.name} className="rounded-lg bg-[var(--color-bg)] px-3 py-3">
                  <div className="font-medium">{deployment.name}</div>
                  <div className="mt-1 text-sm text-[var(--color-text-muted)]">
                    {deployment.readyReplicas}/{deployment.replicas} ready ·{" "}
                    {deployment.availableReplicas} available
                  </div>
                  {deployment.image && (
                    <div className="mt-1 text-xs font-mono text-[var(--color-text-muted)]">
                      {deployment.image}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel title="Pods">
          {app.live.pods.length === 0 ? (
            <EmptyState label="No live pods found" />
          ) : (
            <div className="space-y-3">
              {app.live.pods.map((pod) => (
                <div key={pod.name} className="rounded-lg bg-[var(--color-bg)] px-3 py-3">
                  <div className="font-medium">{pod.name}</div>
                  <div className="mt-1 text-sm text-[var(--color-text-muted)]">
                    {pod.phase} · {pod.readyContainers}/{pod.totalContainers} ready ·{" "}
                    {pod.restartCount} restart{pod.restartCount === 1 ? "" : "s"}
                  </div>
                  {pod.waitingReason && (
                    <div className="mt-1 text-xs text-amber-300">{pod.waitingReason}</div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel title="Services">
          {app.live.services.length === 0 ? (
            <EmptyState label="No live services found" />
          ) : (
            <div className="space-y-3">
              {app.live.services.map((service) => (
                <div key={service.name} className="rounded-lg bg-[var(--color-bg)] px-3 py-3">
                  <div className="font-medium">{service.name}</div>
                  <div className="mt-1 text-sm text-[var(--color-text-muted)]">
                    {service.type ?? "ClusterIP"} ·{" "}
                    {service.ports.map((port) => port.port).filter(Boolean).join(", ")}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel title="Ingresses">
          {app.live.ingresses.length === 0 ? (
            <EmptyState label="No live ingresses found" />
          ) : (
            <div className="space-y-3">
              {app.live.ingresses.map((ingress) => (
                <div key={ingress.name} className="rounded-lg bg-[var(--color-bg)] px-3 py-3">
                  <div className="font-medium">{ingress.name}</div>
                  <div className="mt-1 text-sm text-[var(--color-text-muted)]">
                    {ingress.hosts.join(", ") || "No host"}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}

function Panel({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-[var(--shadow-sm)]">
      <h2 className="mb-4 text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--color-text-muted)]">
        {title}
      </h2>
      {children}
    </div>
  );
}

function InfoRow({
  label,
  value,
  mono,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <dt className="text-sm text-[var(--color-text-muted)]">{label}</dt>
      <dd className={`text-right text-sm ${mono ? "font-mono text-xs" : ""}`}>{value}</dd>
    </div>
  );
}

function EmptyState({ label }: { label: string }) {
  return <p className="text-sm text-[var(--color-text-muted)]">{label}</p>;
}
