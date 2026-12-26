"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import type {
  AppBuildStatusPayload,
  AppInfo,
  AppStatusPayload,
  LiveDeployment,
  LivePod,
} from "@/lib/types";
import { canAccessUiAction } from "@/lib/ui-permissions";
import { DeploymentPipeline } from "./deployment-pipeline";
import { BuildOutputPanel } from "./build-output-panel";
import { useToast } from "./toast-provider";
import {
  extractOperationSummary,
  isPendingOperation,
  type OperationSummaryInfo,
} from "@/lib/operation-result";
import { OperationSummary } from "./operation-summary";

type Tab = "cluster" | "output" | "logs";
type DeliveryAction = "deploy" | "restart" | "refresh";

export function DeploymentsView({ appName }: { appName: string }) {
  const router = useRouter();
  const { pushToast } = useToast();
  const { data: session } = useSession();
  const roles = session?.roles;

  const [status, setStatus] = useState<AppStatusPayload | null>(null);
  const [buildInfo, setBuildInfo] = useState<AppBuildStatusPayload | null>(null);
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("cluster");
  const [buildOutput, setBuildOutput] = useState<string | null>(null);
  const [logsOutput, setLogsOutput] = useState<string | null>(null);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logsError, setLogsError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<DeliveryAction | null>(null);
  const [lastAction, setLastAction] = useState<DeliveryAction | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [lastOperation, setLastOperation] = useState<OperationSummaryInfo | null>(null);

  const prevStatusRef = useRef("");
  const prevBuildRef = useRef("");
  const prevInfoRef = useRef("");

  const canDeploy = canAccessUiAction("deploy", roles);
  const canRestart = canAccessUiAction("restart", roles);
  const canRefresh = canAccessUiAction("deploy", roles);

  useEffect(() => {
    let active = true;

    const refresh = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const [statusRes, buildRes, appRes] = await Promise.all([
          fetch(`/api/apps/${appName}/status`, { cache: "no-store" }),
          fetch(`/api/apps/${appName}/build`, { cache: "no-store" }),
          fetch(`/api/apps/${appName}`, { cache: "no-store" }),
        ]);

        const statusData = await statusRes.json();
        const buildData = await buildRes.json();
        const appData = await appRes.json();

        if (!statusRes.ok) throw new Error(statusData.error || "Failed to load status");
        if (!appRes.ok) throw new Error(appData.error || "Failed to load app");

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

          const infoJson = JSON.stringify(appData);
          if (infoJson !== prevInfoRef.current) {
            prevInfoRef.current = infoJson;
            setAppInfo(appData);
          }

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

  useEffect(() => {
    if (tab !== "logs") return;

    let active = true;

    const refreshLogs = async () => {
      setLogsLoading(true);
      try {
        const response = await fetch(`/api/apps/${appName}/logs`, { cache: "no-store" });
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.error || "Failed to load logs");
        }

        if (active) {
          const output =
            typeof data.output === "string"
              ? data.output
              : Array.isArray(data.lines)
                ? data.lines.join("\n")
                : "";
          setLogsOutput(output);
          setLogsError(null);
        }
      } catch (err) {
        if (active) {
          setLogsError(err instanceof Error ? err.message : "Failed to load logs");
        }
      } finally {
        if (active) setLogsLoading(false);
      }
    };

    refreshLogs();
    const timer = window.setInterval(refreshLogs, 10_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [appName, tab]);

  const runAction = async (action: DeliveryAction) => {
    setPendingAction(action);
    setLastAction(action);
    setActionError(null);
    setLastOperation(null);

    try {
      const response = await fetch(`/api/apps/${appName}/${action}`, {
        method: "POST",
      });
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || `${action} failed`);
      }

      const operation = extractOperationSummary(data);
      if (operation) setLastOperation(operation);

      if (data.output) {
        sessionStorage.setItem(`deploy-output:${appName}`, data.output);
        setBuildOutput(data.output);
        setTab("output");
      }

      pushToast({
        kind: "success",
        title:
          action === "deploy"
            ? "Deploy started"
            : action === "restart"
              ? "Restart started"
              : isPendingOperation(operation)
                ? "Refresh request accepted"
                : "Refresh completed",
        description: appName,
      });

      router.refresh();
    } catch (err) {
      const message = err instanceof Error ? err.message : `${action} failed`;
      setActionError(message);
      pushToast({
        kind: "error",
        title:
          action === "deploy"
            ? "Deploy failed"
            : action === "restart"
              ? "Restart failed"
              : "Refresh failed",
        description: message,
      });
    } finally {
      setPendingAction(null);
    }
  };

  if (loading) {
    return (
      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-12 text-center">
        <div className="inline-block h-5 w-5 rounded-full border-2 border-[var(--color-accent)] border-t-transparent animate-spin" />
        <p className="mt-3 text-sm text-[var(--color-text-muted)]">Loading deployment status...</p>
      </div>
    );
  }

  if (error || !appInfo) {
    return (
      <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-6 text-center">
        <p className="text-red-400">{error || "Failed to load app"}</p>
      </div>
    );
  }

  const deployments = status?.deployments ?? [];
  const pods = status?.pods ?? [];
  const totalReady = deployments.reduce((s, d) => s + (d.readyReplicas ?? 0), 0);
  const totalReplicas = deployments.reduce((s, d) => s + (d.replicas ?? 0), 0);
  const deployStatus = (status?.status as "running" | "pending" | "error" | "unknown") ?? "unknown";

  const sourceType = buildInfo?.sourceType ?? "unknown";
  const deployable = Boolean(buildInfo?.deployable);
  const imagePlaceholder = Boolean(buildInfo?.imagePlaceholder);
  const imageConfigured = Boolean(buildInfo?.imageConfigured);
  const repoConfigured = Boolean(buildInfo?.repoConfigured);

  const tabs: { key: Tab; label: string }[] = [
    { key: "cluster", label: "Cluster Status" },
    { key: "output", label: "Build Output" },
    { key: "logs", label: "Logs" },
  ];

  const topMessage =
    sourceType === "git"
      ? buildInfo?.status === "not_started"
        ? "Git source is configured, but no build has been triggered yet."
        : buildInfo?.status === "running"
          ? "Build is running. Deployment state will update when the build completes."
          : buildInfo?.status === "failed"
            ? "Latest build failed. Review build output before retrying deployment."
            : buildInfo?.status === "succeeded"
              ? "Build completed. Cluster state below reflects the latest rollout."
              : buildInfo?.reason || "Build state is currently unavailable."
      : sourceType === "image"
        ? imagePlaceholder
          ? "This app was created with a placeholder image. It is not deployable yet."
          : imageConfigured
            ? "This app uses a direct image source. No build pipeline is expected."
            : "No valid image is configured for this app yet."
        : buildInfo?.reason || "Delivery source is not fully configured yet.";

  return (
    <div className="space-y-6">
      <DeploymentPipeline
        sourceType={sourceType}
        buildRequired={buildInfo?.buildRequired ?? false}
        buildStatus={buildInfo?.status ?? "unknown"}
        deployStatus={deployStatus}
        totalReplicas={totalReplicas}
        readyReplicas={totalReady}
        imageConfigured={imageConfigured}
        imagePlaceholder={imagePlaceholder}
        deployable={deployable}
        activeAction={lastAction}
        operationStatus={lastOperation?.operationStatus ?? (pendingAction === "deploy" ? "request_sent" : undefined)}
      />

      <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-sm)]">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
          <div className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--color-text-muted)]">
              Delivery state
            </div>
            <p className="text-sm text-[var(--color-text)]">{topMessage}</p>
            <div className="flex flex-wrap gap-2 text-xs text-[var(--color-text-muted)]">
              <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg)] px-2 py-1">
                source: {sourceType}
              </span>
              {sourceType === "git" && (
                <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg)] px-2 py-1">
                  repo: {repoConfigured ? "configured" : "missing"}
                </span>
              )}
              {sourceType !== "git" && (
                <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg)] px-2 py-1">
                  image: {imagePlaceholder ? "placeholder" : imageConfigured ? "configured" : "missing"}
                </span>
              )}
              <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg)] px-2 py-1">
                build: {buildInfo?.status ?? "unknown"}
              </span>
            </div>
          </div>

          <div className="flex w-full flex-col gap-3 xl:w-auto xl:min-w-[420px]">
            <div className="flex flex-wrap gap-2">
              {canDeploy && (
                <ActionButton
                  label={pendingAction === "deploy" ? "Deploying..." : "Deploy"}
                  onClick={() => runAction("deploy")}
                  disabled={pendingAction !== null || !deployable}
                  primary
                />
              )}
              {canRestart && (
                <ActionButton
                  label={pendingAction === "restart" ? "Restarting..." : "Restart"}
                  onClick={() => runAction("restart")}
                  disabled={pendingAction !== null || deployments.length === 0}
                />
              )}
              {canRefresh && (
                <ActionButton
                  label={pendingAction === "refresh" ? "Refreshing..." : "Refresh"}
                  onClick={() => runAction("refresh")}
                  disabled={pendingAction !== null}
                />
              )}
            </div>
          </div>
        </div>
      </div>

      <OperationSummary
        operation={lastOperation}
        action={lastAction || "operation"}
        target={appName}
        requesting={pendingAction !== null}
        error={actionError}
        onFailed={(operation) => {
          setActionError(operation.error || operation.operationSummary || "Operation failed");
        }}
      />

      {actionError && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300 shadow-[var(--shadow-sm)]">
          {actionError}
        </div>
      )}

      {(buildInfo?.warnings ?? []).map((w) => (
        <div
          key={`build-${w}`}
          className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-300 shadow-[var(--shadow-sm)]"
        >
          {w}
        </div>
      ))}

      {(status?.warnings ?? []).map((w) => (
        <div
          key={w}
          className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-300 shadow-[var(--shadow-sm)]"
        >
          {w}
        </div>
      ))}

      {!deployable && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300 shadow-[var(--shadow-sm)]">
          Deployment cannot become healthy until a valid delivery source produces a deployable image.
        </div>
      )}

      <div className="flex gap-1 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-1 shadow-[var(--shadow-sm)]">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`rounded-lg px-4 py-2.5 text-sm font-medium transition-colors ${
              tab === t.key
                ? "bg-[var(--color-accent)]/15 text-[var(--color-accent)]"
                : "text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "cluster" ? (
        <ClusterStatus
          deployments={deployments}
          pods={pods}
          totalReady={totalReady}
          totalReplicas={totalReplicas}
          deployable={deployable}
        />
      ) : tab === "output" ? (
        <BuildOutputPanel output={buildOutput} buildStatus={buildInfo?.status ?? "unknown"} />
      ) : (
        <LogsOutputPanel output={logsOutput} loading={logsLoading} error={logsError} />
      )}
    </div>
  );
}

function LogsOutputPanel({
  output,
  loading,
  error,
}: {
  output: string | null;
  loading: boolean;
  error: string | null;
}) {
  if (loading && !output) {
    return (
      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-8 text-center">
        <div className="inline-block h-4 w-4 rounded-full border-2 border-[var(--color-accent)] border-t-transparent animate-spin" />
        <p className="mt-3 text-sm text-[var(--color-text-muted)]">Loading logs...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-6 text-sm text-red-300">
        {error}
      </div>
    );
  }

  if (!output) {
    return (
      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-8 text-center">
        <p className="text-sm text-[var(--color-text-muted)]">
          No runtime logs available yet.
        </p>
      </div>
    );
  }

  const lines = output.split("\n").filter(Boolean);

  return (
    <div className="rounded-lg border border-[var(--color-border)] bg-[#0d1117] overflow-auto max-h-[500px]">
      <div className="p-4 font-mono text-xs leading-relaxed">
        {lines.map((line, i) => (
          <div key={`${i}-${line}`} className="flex gap-3 hover:bg-white/5 px-1 -mx-1 rounded">
            <span className="text-[var(--color-text-muted)]/40 select-none shrink-0 tabular-nums">
              {String(i + 1).padStart(3)}
            </span>
            <span className="text-gray-300">{line}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function ClusterStatus({
  deployments,
  pods,
  totalReady,
  totalReplicas,
  deployable,
}: {
  deployments: LiveDeployment[];
  pods: LivePod[];
  totalReady: number;
  totalReplicas: number;
  deployable: boolean;
}) {
  return (
    <div className="space-y-6">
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
              !deployable
                ? "border-red-500/20 bg-red-500/10 text-red-300"
                : totalReady === totalReplicas && totalReplicas > 0
                  ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-300"
                  : totalReplicas > 0
                    ? "border-amber-500/20 bg-amber-500/10 text-amber-300"
                    : "border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text-muted)]"
            }`}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-current animate-pulse" />
            {!deployable
              ? "Not deployable"
              : totalReady === totalReplicas && totalReplicas > 0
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

      <div className="space-y-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
          Deployments ({deployments.length})
        </h2>
        {deployments.length === 0 ? (
          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 text-center text-sm text-[var(--color-text-muted)] shadow-[var(--shadow-sm)]">
            {deployable
              ? "No deployments found yet. Trigger a deploy to create runtime resources."
              : "No deployments should be expected until a valid image is available."}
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
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-mono text-sm">{d.name}</span>
                  <span className={`text-sm font-medium ${healthy ? "text-emerald-300" : "text-amber-300"}`}>
                    {d.readyReplicas}/{d.replicas} ready
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-[var(--color-bg)]">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      healthy ? "bg-emerald-500" : "bg-amber-500"
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <div className="mt-2 flex gap-4 text-xs text-[var(--color-text-muted)]">
                  {d.image && <span className="truncate font-mono">{d.image}</span>}
                  <span>updated: {d.updatedReplicas ?? 0}</span>
                  <span>available: {d.availableReplicas ?? 0}</span>
                </div>
              </div>
            );
          })
        )}
      </div>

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

function ActionButton({
  label,
  onClick,
  disabled,
  primary,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  primary?: boolean;
}) {
  return (
    <button
      disabled={disabled}
      onClick={onClick}
      className={
        primary
          ? "rounded-lg bg-[var(--color-accent)] px-3 py-2 text-sm text-[var(--color-text-inverse)] transition-opacity hover:opacity-90 disabled:opacity-50"
          : "rounded-lg border border-[var(--color-border)] px-3 py-2 text-sm text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)] disabled:opacity-50"
      }
    >
      {label}
    </button>
  );
}
