"use client";

import type { AppInfo } from "@/lib/types";

export function AppStatusBanner({ app }: { app: AppInfo }) {
  const deployments = app.live.deployments;
  const pods = app.live.pods;
  const warnings = app.warnings ?? [];

  const totalReady = deployments.reduce((s, d) => s + (d.readyReplicas ?? 0), 0);
  const totalReplicas = deployments.reduce((s, d) => s + (d.replicas ?? 0), 0);

  const podWithIssue = pods.find((p) => p.waitingReason || p.phase === "Failed");
  const hasIngressNoUrl = !!app.ingress?.host && !app.url;

  let state: "healthy" | "degraded" | "down" | "idle" = "idle";
  let message = "Unknown state";
  let hint = "Review deployments and logs";

  if (totalReplicas === 0) {
    state = "idle";
    message = "App not deployed";
    hint = "Deploy the app to create live workloads";
  } else if (podWithIssue) {
    state = totalReady > 0 ? "degraded" : "down";
    message = podWithIssue.waitingReason
      ? `Pod issue: ${podWithIssue.waitingReason}`
      : "One or more pods failed";
    hint = "Check deployments, events, or restart app";
  } else if (warnings.length > 0) {
    state = "degraded";
    message = "App is running with warnings";
    hint = "Review warnings and cluster status";
  } else if (hasIngressNoUrl) {
    state = "degraded";
    message = "Ingress exists but app URL is not available yet";
    hint = "Check ingress and edge routing";
  } else if (totalReady === totalReplicas && totalReplicas > 0) {
    state = "healthy";
    message = "App is running normally";
    hint = app.url ? "Traffic endpoint is available" : "Cluster workload is healthy";
  } else if (totalReady > 0) {
    state = "degraded";
    message = "App is partially available";
    hint = "Some replicas are not ready";
  } else {
    state = "down";
    message = "App is not serving traffic";
    hint = "Check deployments, logs, and restart the app";
  }

  return (
    <div
      className={`mb-6 rounded-lg border p-4 text-sm
        ${state === "healthy" ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" : ""}
        ${state === "degraded" ? "border-amber-500/30 bg-amber-500/10 text-amber-300" : ""}
        ${state === "down" ? "border-red-500/30 bg-red-500/10 text-red-300" : ""}
        ${state === "idle" ? "border-zinc-500/30 bg-zinc-500/10 text-zinc-300" : ""}
        `}
    >
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="font-medium">{message}</div>
          <div className="mt-1 text-xs opacity-70">
            {totalReady}/{totalReplicas} replicas ready
            {warnings.length > 0 ? ` · ${warnings.length} warning${warnings.length === 1 ? "" : "s"}` : ""}
          </div>
        </div>

        <div className="text-right text-xs opacity-80">
          {hint}
        </div>
      </div>
    </div>
  );
}
