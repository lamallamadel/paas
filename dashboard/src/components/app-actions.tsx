"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "./toast-provider";
import { useSession } from "next-auth/react";
import { canAccessUiAction } from "@/lib/ui-permissions";
import type { AppInfo } from "@/lib/types";
import {
  extractOperationSummary,
  isPendingOperation,
  type OperationSummaryInfo,
} from "@/lib/operation-result";
import { OperationSummary } from "./operation-summary";

export function AppActions({
  app,
  readOnly = false,
}: {
  app: AppInfo;
  readOnly?: boolean;
}) {
  const router = useRouter();
  const { pushToast } = useToast();
  const { data: session } = useSession();
  const roles = session?.roles;

  const [pendingAction, setPendingAction] = useState<"deploy" | "restart" | null>(null);
  const [lastAction, setLastAction] = useState<"deploy" | "restart" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastOperation, setLastOperation] = useState<OperationSummaryInfo | null>(null);

  const canDeploy = canAccessUiAction("deploy", roles);
  const canRestart = canAccessUiAction("restart", roles);

  const deployments = app.live.deployments;
  const totalReady = deployments.reduce((s, d) => s + (d.readyReplicas ?? 0), 0);
  const totalReplicas = deployments.reduce((s, d) => s + (d.replicas ?? 0), 0);
  const hasPodIssue = app.live.pods.some((p) => p.waitingReason || p.phase === "Failed");
  const hasWarnings = (app.warnings?.length ?? 0) > 0;

  let appState: "idle" | "healthy" | "degraded" | "down" = "idle";
  if (totalReplicas === 0) {
    appState = "idle";
  } else if (hasPodIssue) {
    appState = totalReady > 0 ? "degraded" : "down";
  } else if (hasWarnings) {
    appState = "degraded";
  } else if (totalReady === totalReplicas) {
    appState = "healthy";
  } else if (totalReady > 0) {
    appState = "degraded";
  } else {
    appState = "down";
  }

  const primaryAction: "deploy" | "restart" | null =
    appState === "idle"
      ? canDeploy
        ? "deploy"
        : null
      : appState === "healthy"
        ? null
        : canRestart
          ? "restart"
          : canDeploy
            ? "deploy"
            : null;

  const helperText =
    appState === "idle"
      ? "This app has no live deployment yet."
      : appState === "healthy"
        ? "App is healthy. Use actions only when you need a rollout or recovery."
        : appState === "degraded"
          ? "App is partially available. Recovery action is recommended."
          : "App is unavailable. Recovery action is recommended.";

  const runAction = async (action: "deploy" | "restart") => {
    setPendingAction(action);
    setLastAction(action);
    setError(null);
    setLastOperation(null);

    try {
      const response = await fetch(`/api/apps/${app.name}/${action}`, {
        method: "POST",
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || `${action} failed`);
      }

      const operation = extractOperationSummary(data);
      if (operation) setLastOperation(operation);

      if (data.output) {
        sessionStorage.setItem(`deploy-output:${app.name}`, data.output);
      }

      const operationPending = isPendingOperation(operation);

      pushToast({
        kind: "success",
        title: operationPending
          ? action === "deploy"
            ? "Deploy request accepted"
            : "Restart request accepted"
          : action === "deploy"
            ? "Deploy completed"
            : "Restart completed",
        description: operationPending && operation ? operation.operationId : app.name,
      });

      router.refresh();
    } catch (err) {
      const message = err instanceof Error ? err.message : `${action} failed`;
      setError(message);

      pushToast({
        kind: "error",
        title: action === "deploy" ? "Deploy failed" : "Restart failed",
        description: message,
      });
    } finally {
      setPendingAction(null);
    }
  };

  return (
    <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-5 lg:col-span-2">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
            Quick actions
          </h2>
          <p className="mt-2 text-sm text-[var(--color-text-muted)]">
            {helperText}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {canDeploy && (
            <ActionButton
              disabled={pendingAction !== null || readOnly}
              label={pendingAction === "deploy" ? "Deploying..." : "Deploy"}
              onClick={() => runAction("deploy")}
              primary={primaryAction === "deploy"}
            />
          )}

          {canRestart && (
            <ActionButton
              disabled={pendingAction !== null || readOnly}
              label={pendingAction === "restart" ? "Restarting..." : "Restart"}
              onClick={() => runAction("restart")}
              primary={primaryAction === "restart"}
            />
          )}
        </div>
      </div>

      <OperationSummary
        operation={lastOperation}
        action={lastAction || "operation"}
        target={app.name}
        requesting={pendingAction !== null}
        error={error}
        onFailed={(operation) => {
          setError(operation.error || operation.operationSummary || "Operation failed");
        }}
      />

      {error && (
        <div className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}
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
          ? "rounded-lg bg-[var(--color-accent)] px-3 py-2 text-sm text-[var(--color-text-inverse)] hover:opacity-90 disabled:opacity-50"
          : "rounded-lg border px-3 py-2 text-sm disabled:opacity-50"
      }
    >
      {label}
    </button>
  );
}
