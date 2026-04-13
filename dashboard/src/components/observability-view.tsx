"use client";

import { useEffect, useRef, useState } from "react";
import type { AppMetricsPayload, AppHealthPayload } from "@/lib/types";
import { ResourceBars } from "./resource-bars";
import { LogViewer } from "./log-viewer";

export function ObservabilityView({ appName }: { appName: string }) {
  const [metrics, setMetrics] = useState<AppMetricsPayload | null>(null);
  const [health, setHealth] = useState<AppHealthPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const prevMetrics = useRef("");
  const prevHealth = useRef("");

  useEffect(() => {
    let active = true;

    const refresh = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const [metricsRes, healthRes] = await Promise.all([
          fetch(`/api/apps/${appName}/metrics`, { cache: "no-store" }),
          fetch(`/api/apps/${appName}/health`, { cache: "no-store" }),
        ]);

        if (active) {
          if (metricsRes.ok) {
            const metricsData = await metricsRes.json();
            const mJson = JSON.stringify(metricsData);
            if (mJson !== prevMetrics.current) {
              prevMetrics.current = mJson;
              setMetrics(metricsData);
            }
          }
          if (healthRes.ok) {
            const healthData = await healthRes.json();
            const hJson = JSON.stringify(healthData);
            if (hJson !== prevHealth.current) {
              prevHealth.current = hJson;
              setHealth(healthData);
            }
          }
          setError(null);
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Failed to load");
      } finally {
        if (active) setLoading(false);
      }
    };

    refresh();
    const timer = window.setInterval(refresh, 15_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [appName]);

  if (loading) {
    return (
      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-12 text-center">
        <div className="inline-block w-5 h-5 border-2 border-[var(--color-accent)] border-t-transparent rounded-full animate-spin" />
        <p className="mt-3 text-sm text-[var(--color-text-muted)]">Loading observability data...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-6 text-center">
        <p className="text-red-400">{error}</p>
      </div>
    );
  }

  const warnings = [
    ...(metrics?.warnings ?? []),
    ...(health?.warnings ?? []),
  ];

  return (
    <div className="space-y-6">
      {/* Warnings */}
      {warnings.map((w) => (
        <div
          key={w}
          className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-300"
        >
          {w}
        </div>
      ))}

      {/* Metrics cards */}
      <MetricsCards metrics={metrics} />

      {/* Health check */}
      <HealthStatus health={health} />

      {/* Resource allocation */}
      {metrics && (
        <ResourceBars
          resources={metrics.resources}
          actual={metrics.totals}
        />
      )}

      {/* Live Logs */}
      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--color-border)]">
          <h3 className="text-sm font-medium">Live Logs</h3>
        </div>
        <div className="p-0">
          <LogViewer appName={appName} />
        </div>
      </div>
    </div>
  );
}

function MetricsCards({ metrics }: { metrics: AppMetricsPayload | null }) {
  const cards = [
    {
      label: "CPU",
      value: metrics?.totals?.cpu ?? "—",
      sub: `${metrics?.pods?.length ?? 0} pod${(metrics?.pods?.length ?? 0) !== 1 ? "s" : ""}`,
      icon: (
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 3v1.5M4.5 8.25H3m18 0h-1.5M4.5 12H3m18 0h-1.5m-15 3.75H3m18 0h-1.5M8.25 19.5V21M12 3v1.5m0 15V21m3.75-18v1.5m0 15V21m-9-1.5h10.5a2.25 2.25 0 002.25-2.25V6.75a2.25 2.25 0 00-2.25-2.25H6.75A2.25 2.25 0 004.5 6.75v10.5a2.25 2.25 0 002.25 2.25z" />
        </svg>
      ),
    },
    {
      label: "Memory",
      value: metrics?.totals?.memory ?? "—",
      sub: "current usage",
      icon: (
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zm0 9.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zm0 9.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25a2.25 2.25 0 01-2.25-2.25v-2.25z" />
        </svg>
      ),
    },
    {
      label: "Restarts",
      value: metrics?.restarts != null ? String(metrics.restarts) : "—",
      sub: "total across pods",
      icon: (
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182" />
        </svg>
      ),
    },
    {
      label: "Uptime",
      value: metrics?.uptime ?? "—",
      sub: "since oldest pod",
      icon: (
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      ),
    },
  ];

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
      {cards.map((card) => (
        <div
          key={card.label}
          className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
        >
          <div className="flex items-center gap-2 text-[var(--color-text-muted)] mb-2">
            {card.icon}
            <span className="text-xs uppercase tracking-wide font-medium">{card.label}</span>
          </div>
          <div className="text-xl font-semibold font-mono">{card.value}</div>
          <div className="text-xs text-[var(--color-text-muted)] mt-1">{card.sub}</div>
        </div>
      ))}
    </div>
  );
}

function HealthStatus({ health }: { health: AppHealthPayload | null }) {
  if (!health) return null;

  const styles = health.healthy === true
    ? { badge: "bg-emerald-500/10 text-emerald-300 border-emerald-500/20", dot: "bg-emerald-500", label: "Healthy" }
    : health.healthy === false
      ? { badge: "bg-red-500/10 text-red-300 border-red-500/20", dot: "bg-red-500", label: "Unhealthy" }
      : { badge: "bg-amber-500/10 text-amber-300 border-amber-500/20", dot: "bg-amber-500", label: "Unknown" };

  return (
    <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] overflow-hidden">
      <div className="px-4 py-3 border-b border-[var(--color-border)] flex items-center justify-between">
        <h3 className="text-sm font-medium">Health Check</h3>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${styles.badge}`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${styles.dot} animate-pulse`} />
          {styles.label}
        </span>
      </div>
      <div className="p-4 space-y-3">
        {/* Health path */}
        <div className="flex items-center justify-between text-sm">
          <span className="text-[var(--color-text-muted)]">Health Path</span>
          <span className="font-mono text-xs">{health.healthPath}</span>
        </div>

        {/* Probes */}
        <div className="flex items-center justify-between text-sm">
          <span className="text-[var(--color-text-muted)]">Readiness Probe</span>
          <span className="font-mono text-xs">
            {health.probes.readiness
              ? `${health.probes.readiness.path}:${health.probes.readiness.port} (${health.probes.readiness.periodSeconds}s)`
              : "not configured"}
          </span>
        </div>
        <div className="flex items-center justify-between text-sm">
          <span className="text-[var(--color-text-muted)]">Liveness Probe</span>
          <span className="font-mono text-xs">
            {health.probes.liveness
              ? `${health.probes.liveness.path}:${health.probes.liveness.port} (${health.probes.liveness.periodSeconds}s)`
              : "not configured"}
          </span>
        </div>

        {/* Pod conditions */}
        {health.podConditions.length > 0 && (
          <div className="mt-3">
            <div className="text-xs uppercase tracking-wide text-[var(--color-text-muted)] font-medium mb-2">
              Pod Conditions
            </div>
            <div className="space-y-2">
              {health.podConditions.map((pc) => (
                <div
                  key={pc.pod}
                  className="flex items-center justify-between rounded-lg bg-[var(--color-bg)] px-3 py-2"
                >
                  <span className="text-xs font-mono truncate mr-2">{pc.pod}</span>
                  <div className="flex items-center gap-3 text-xs shrink-0">
                    <span className="text-[var(--color-text-muted)]">{pc.phase}</span>
                    <span className="flex items-center gap-1">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          pc.ready ? "bg-emerald-500" : "bg-red-500"
                        }`}
                      />
                      {pc.ready ? "Ready" : "Not Ready"}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <p className="text-xs text-[var(--color-text-muted)]">
          Auto-refresh every 15s
        </p>
      </div>
    </div>
  );
}
