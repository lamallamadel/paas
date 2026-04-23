"use client";

import type { ProjectInfo } from "@/lib/types";

export function ProjectStatusBanner({ project }: { project: ProjectInfo }) {
  const deployments = project.live?.deployments ?? [];
  const pods = project.live?.pods ?? [];
  const warnings = project.warnings ?? [];

  const totalReady = deployments.reduce((s, d) => s + (d.readyReplicas ?? 0), 0);
  const totalReplicas = deployments.reduce((s, d) => s + (d.replicas ?? 0), 0);

  const podIssue = pods.find((p) => p.phase === "Failed");

  let state: "healthy" | "degraded" | "down" | "idle" = "idle";
  let message = "No workloads running";
  let hint = "Deploy the project to create resources";

  if (totalReplicas === 0) {
    state = "idle";
  } else if (podIssue) {
    state = totalReady > 0 ? "degraded" : "down";
    message = "Some workloads failed";
    hint = "Check pods and deployments";
  } else if (warnings.length > 0) {
    state = "degraded";
    message = "Project has warnings";
    hint = "Review warnings";
  } else if (totalReady === totalReplicas) {
    state = "healthy";
    message = "All workloads running";
    hint = "System is stable";
  } else if (totalReady > 0) {
    state = "degraded";
    message = "Partially available";
    hint = "Some workloads are not ready";
  } else {
    state = "down";
    message = "No workloads are ready";
    hint = "Check deployments and restart";
  }

  return (
    <div
      className={`mb-6 rounded-lg border p-4 text-sm
        ${state === "healthy" ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" : ""}
        ${state === "degraded" ? "border-amber-500/30 bg-amber-500/10 text-amber-300" : ""}
        ${state === "down" ? "border-red-500/30 bg-red-500/10 text-red-300" : ""}
        ${state === "idle" ? "border-zinc-500/30 bg-zinc-500/10 text-zinc-300" : ""}`}
    >
      <div className="flex items-center justify-between">
        <div>
          <div className="font-medium">{message}</div>
          <div className="mt-1 text-xs opacity-70">
            {totalReady}/{totalReplicas} replicas ready
            {warnings.length > 0 ? ` · ${warnings.length} warning(s)` : ""}
          </div>
        </div>

        <div className="text-xs opacity-80">{hint}</div>
      </div>
    </div>
  );
}
