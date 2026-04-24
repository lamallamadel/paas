"use client";

import { useEffect, useRef, useState } from "react";
import type { AppStatusPayload, LiveDeployment, LivePod } from "@/lib/types";
import { DeploymentPipeline } from "./deployment-pipeline";
import { BuildOutputPanel } from "./build-output-panel";

type Tab = "cluster" | "output";

interface BuildInfo {
  buildRequired: boolean;
  status: string;
  jobName?: string;
}

export function DeploymentsView({ appName }: { appName: string }) {
  const [status, setStatus] = useState<AppStatusPayload | null>(null);
  const [buildInfo, setBuildInfo] = useState<BuildInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("cluster");
  const [buildOutput, setBuildOutput] = useState<string | null>(null);
  const prevStatusRef = useRef("");
  const prevBuildRef = useRef("");

  useEffect(() => {
    let active = true;

    const refresh = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const [statusRes, buildRes] = await Promise.all([
          fetch(`/api/apps/${appName}/status`, { cache: "no-store" }),
          fetch(`/api/apps/${appName}/build`, { cache: "no-store" }),
        ]);

        const statusData = await statusRes.json();
        const buildData = await buildRes.json();

        if (!statusRes.ok) throw new Error(statusData.error || "Failed to load status");

        if (active) {
          const statusJson = JSON.stringify(statusData);
          if (statusJson !== prevStatusRef.current) {
            prevStatusRef.current = statusJson;
            setStatus(statusData);
          }

          const buildJson = JSON.stringify(buildData);
          if (buildJson !== prevBuildRef.current) {
            prevBuildRef.current = buildJson;
            setBuildInfo(buildData);
          }

          // Read cached deploy/build output
          const cached = sessionStorage.getItem(`deploy-output:${appName}`);
          setBuildOutput(cached);

          setError(null);
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Failed to load");
      } finally {
        if (active) setLoading(false);
      }
    };

    refresh();
    const timer = window.setInterval(refresh, 10_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [appName]);

  if (loading) {
    return (
      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-12 text-center">
        <div className="inline-block w-5 h-5 border-2 border-[var(--color-accent)] border-t-transparent rounded-full animate-spin" />
        <p className="mt-3 text-sm text-[var(--color-text-muted)]">Loading deployment status...</p>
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

  const deployments = status?.deployments ?? [];
  const pods = status?.pods ?? [];
  const totalReady = deployments.reduce((s, d) => s + (d.readyReplicas ?? 0), 0);
  const totalReplicas = deployments.reduce((s, d) => s + (d.replicas ?? 0), 0);
  const deployStatus = status?.status as "running" | "pending" | "error" | "unknown" ?? "unknown";

  const tabs: { key: Tab; label: string }[] = [
    { key: "cluster", label: "Cluster Status" },
    { key: "output", label: "Build Output" },
  ];

  return (
    <div className="space-y-6">
      {/* Pipeline */}
      <DeploymentPipeline
        buildRequired={buildInfo?.buildRequired ?? false}
        buildStatus={buildInfo?.status ?? "unknown"}
        deployStatus={deployStatus}
        totalReplicas={totalReplicas}
        readyReplicas={totalReady}
      />

      {/* Warnings */}
      {(status?.warnings ?? []).map((w) => (
        <div
          key={w}
          className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-300 shadow-[var(--shadow-sm)]"
        >
          {w}
        </div>
      ))}

      {/* Tab bar */}
      <div className="flex gap-1 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-1 shadow-[var(--shadow-sm)]">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`rounded-lg px-4 py-2.5 text-sm font-medium transition-colors ${
              tab === t.key
                ? "bg-[var(--color-accent)]/15 text-[var(--color-accent)]"
                : "text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab content */}
      {tab === "cluster" ? (
        <ClusterStatus deployments={deployments} pods={pods} totalReady={totalReady} totalReplicas={totalReplicas} />
      ) : (
        <BuildOutputPanel output={buildOutput} buildStatus={buildInfo?.status ?? "unknown"} />
      )}
    </div>
  );
}

/* ---------- Cluster Status sub-view (extracted from old DeploymentsView) ---------- */

function ClusterStatus({
  deployments,
  pods,
  totalReady,
  totalReplicas,
}: {
  deployments: LiveDeployment[];
  pods: LivePod[];
  totalReady: number;
  totalReplicas: number;
}) {
  return (
    <div className="space-y-6">
      {/* Summary */}
      <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-sm)]">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-xs uppercase tracking-wide text-[var(--color-text-muted)]">
              Deployment Status
            </div>
            <div className="mt-1 text-sm">
              <span className="font-semibold">{totalReady}/{totalReplicas}</span>{" "}
              <span className="text-[var(--color-text-muted)]">replicas ready</span>
            </div>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
              totalReady === totalReplicas && totalReplicas > 0
                ? "bg-emerald-500/10 text-emerald-300 border-emerald-500/20"
                : totalReplicas > 0
                  ? "bg-amber-500/10 text-amber-300 border-amber-500/20"
                  : "bg-[var(--color-bg)] text-[var(--color-text-muted)] border-[var(--color-border)]"
            }`}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-current animate-pulse" />
            {totalReady === totalReplicas && totalReplicas > 0
              ? "Healthy"
              : totalReplicas > 0
                ? "Rolling out"
                : "No deployments"}
          </span>
        </div>
        <p className="mt-2 text-xs text-[var(--color-text-muted)]">
          Auto-refresh every 10s
        </p>
      </div>

      {/* Deployments */}
      <div className="space-y-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
          Deployments ({deployments.length})
        </h2>
        {deployments.length === 0 ? (
          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 text-center text-sm text-[var(--color-text-muted)] shadow-[var(--shadow-sm)]">
            No deployments found. The app may still be deploying.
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
                <div className="flex items-center justify-between mb-2">
                  <span className="font-mono text-sm">{d.name}</span>
                  <span className={`text-sm font-medium ${healthy ? "text-emerald-300" : "text-amber-300"}`}>
                    {d.readyReplicas}/{d.replicas} ready
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[var(--color-bg)] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      healthy ? "bg-emerald-500" : "bg-amber-500"
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <div className="mt-2 flex gap-4 text-xs text-[var(--color-text-muted)]">
                  {d.image && <span className="font-mono truncate">{d.image}</span>}
                  <span>updated: {d.updatedReplicas ?? 0}</span>
                  <span>available: {d.availableReplicas ?? 0}</span>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Pods */}
      <div className="space-y-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
          Pods ({pods.length})
        </h2>
        {pods.length === 0 ? (
          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 text-center text-sm text-[var(--color-text-muted)] shadow-[var(--shadow-sm)]">
            No pods found.
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-sm)]">
            <table className="w-full text-sm">
              <thead className="bg-[var(--color-bg)] text-[var(--color-text-muted)]">
                <tr>
                  <th className="px-4 py-2.5 text-left font-medium">Pod</th>
                  <th className="px-4 py-2.5 text-left font-medium">Phase</th>
                  <th className="px-4 py-2.5 text-left font-medium">Ready</th>
                  <th className="px-4 py-2.5 text-left font-medium">Restarts</th>
                  <th className="px-4 py-2.5 text-left font-medium">Node</th>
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
                            p.phase === "Running"
                              ? "bg-emerald-500"
                              : p.phase === "Pending"
                                ? "bg-amber-500 animate-pulse"
                                : "bg-red-500"
                          }`}
                        />
                        {p.phase}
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
