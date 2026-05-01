"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  extractOperationSummary,
  isFailedOperation,
  isSucceededOperation,
  type OperationSummaryInfo,
} from "@/lib/operation-result";

type ActionKind =
  | "operation"
  | "delete-project"
  | "delete-app"
  | "delete-service"
  | "deploy"
  | "restart"
  | "refresh"
  | "create-project"
  | "add-service"
  | "attach-service"
  | "detach-service";

type OperationSummaryProps = {
  operation: OperationSummaryInfo | null;
  action?: ActionKind;
  target?: string;
  requesting?: boolean;
  error?: string | null;
  onSucceeded?: (operation: OperationSummaryInfo) => void;
  onFailed?: (operation: OperationSummaryInfo) => void;
};

const ACTION_COPY: Record<ActionKind, {
  requestSent: string;
  accepted: string;
  running: string;
  succeeded: string;
  failed: string;
}> = {
  operation: {
    requestSent: "Request sent",
    accepted: "Request accepted",
    running: "Operation running",
    succeeded: "Operation completed",
    failed: "Operation failed",
  },
  "delete-project": {
    requestSent: "Delete request sent",
    accepted: "Project deletion accepted",
    running: "Deleting project",
    succeeded: "Project deleted",
    failed: "Project deletion failed",
  },
  "delete-app": {
    requestSent: "Delete request sent",
    accepted: "Application deletion accepted",
    running: "Deleting application",
    succeeded: "Application deleted",
    failed: "Application deletion failed",
  },
  "delete-service": {
    requestSent: "Delete request sent",
    accepted: "Service removal accepted",
    running: "Removing service",
    succeeded: "Service removed",
    failed: "Service removal failed",
  },
  deploy: {
    requestSent: "Deploy request sent",
    accepted: "Deployment accepted",
    running: "Deployment running",
    succeeded: "Deployment completed",
    failed: "Deployment failed",
  },
  restart: {
    requestSent: "Restart request sent",
    accepted: "Restart accepted",
    running: "Restart running",
    succeeded: "Restart completed",
    failed: "Restart failed",
  },
  refresh: {
    requestSent: "Refresh request sent",
    accepted: "Refresh accepted",
    running: "Refresh running",
    succeeded: "Refresh completed",
    failed: "Refresh failed",
  },
  "create-project": {
    requestSent: "Create request sent",
    accepted: "Project creation accepted",
    running: "Creating project",
    succeeded: "Project created",
    failed: "Project creation failed",
  },
  "add-service": {
    requestSent: "Add service request sent",
    accepted: "Service creation accepted",
    running: "Creating service",
    succeeded: "Service added",
    failed: "Service creation failed",
  },
  "attach-service": {
    requestSent: "Attach request sent",
    accepted: "Service attach accepted",
    running: "Attaching service",
    succeeded: "Service attached",
    failed: "Service attach failed",
  },
  "detach-service": {
    requestSent: "Detach request sent",
    accepted: "Service detach accepted",
    running: "Detaching service",
    succeeded: "Service detached",
    failed: "Service detach failed",
  },
};

function phaseFor(
  operation: OperationSummaryInfo | null,
  requesting: boolean,
  error?: string | null
) {
  if (!operation && requesting) return "request_sent";
  if (!operation && error) return "transport_error";
  if (!operation) return null;

  if (isSucceededOperation(operation)) return "succeeded";
  if (isFailedOperation(operation)) return "failed";

  if (operation.operationStatus === "running") return "running";
  if (operation.operationStatus === "accepted") return "accepted";

  return "unknown";
}

export function OperationSummary({
  operation,
  action = "operation",
  target,
  requesting = false,
  error = null,
  onSucceeded,
  onFailed,
}: OperationSummaryProps) {
  const [current, setCurrent] = useState<OperationSummaryInfo | null>(operation);
  const notifiedRef = useRef<string | null>(null);

  useEffect(() => {
    setCurrent(operation);
    notifiedRef.current = null;
  }, [operation]);

  useEffect(() => {
    if (!current?.operationId) return;

    const status = current.operationStatus || "unknown";
    if (!["accepted", "running"].includes(status)) return;

    let cancelled = false;

    const poll = async () => {
      try {
        const response = await fetch(`/api/operations/${current.operationId}`, { cache: "no-store" });
        if (!response.ok) return;
        const data = await response.json();
        const next = extractOperationSummary(data);
        if (!cancelled && next) {
          setCurrent(next);
        }
      } catch {
        // Keep the last visible operation state.
      }
    };

    poll();
    const timer = window.setInterval(poll, 2_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [current?.operationId, current?.operationStatus]);

  useEffect(() => {
    if (!current?.operationId) return;

    const key = `${current.operationId}:${current.operationStatus || "unknown"}`;
    if (notifiedRef.current === key) return;

    if (isSucceededOperation(current)) {
      notifiedRef.current = key;
      onSucceeded?.(current);
      return;
    }

    if (isFailedOperation(current)) {
      notifiedRef.current = key;
      onFailed?.(current);
    }
  }, [current, onSucceeded, onFailed]);

  const phase = phaseFor(current, requesting, error);
  const copy = ACTION_COPY[action];

  const view = useMemo(() => {
    if (phase === "request_sent") {
      return {
        title: copy.requestSent,
        description: "We are sending your request to the platform.",
        badge: "Sending",
        shell: "border-sky-500/30 bg-sky-500/10",
        text: "text-sky-200",
        dot: "bg-sky-400 animate-pulse",
        activeStep: 0,
      };
    }

    if (phase === "accepted") {
      return {
        title: copy.accepted,
        description: "The platform accepted the request and scheduled the work.",
        badge: "Accepted",
        shell: "border-sky-500/30 bg-sky-500/10",
        text: "text-sky-200",
        dot: "bg-sky-400 animate-pulse",
        activeStep: 1,
      };
    }

    if (phase === "running") {
      return {
        title: copy.running,
        description: "The platform is processing the operation. This can take a moment.",
        badge: "Running",
        shell: "border-amber-500/30 bg-amber-500/10",
        text: "text-amber-200",
        dot: "bg-amber-400 animate-pulse",
        activeStep: 2,
      };
    }

    if (phase === "succeeded") {
      return {
        title: copy.succeeded,
        description: "The operation completed successfully.",
        badge: "Succeeded",
        shell: "border-emerald-500/30 bg-emerald-500/10",
        text: "text-emerald-200",
        dot: "bg-emerald-400",
        activeStep: 3,
      };
    }

    if (phase === "failed") {
      return {
        title: copy.failed,
        description: current?.error || "The platform could not complete the operation.",
        badge: "Failed",
        shell: "border-red-500/30 bg-red-500/10",
        text: "text-red-200",
        dot: "bg-red-400",
        activeStep: 3,
      };
    }

    if (phase === "transport_error") {
      return {
        title: "Request failed",
        description: error || "The request could not reach the platform or returned an unexpected error.",
        badge: "Error",
        shell: "border-red-500/30 bg-red-500/10",
        text: "text-red-200",
        dot: "bg-red-400",
        activeStep: 0,
      };
    }

    if (phase === "unknown") {
      return {
        title: "Operation state unknown",
        description: current?.operationSummary || "The platform returned an operation state the dashboard does not recognize yet.",
        badge: "Unknown",
        shell: "border-zinc-500/30 bg-zinc-500/10",
        text: "text-zinc-200",
        dot: "bg-zinc-400",
        activeStep: 1,
      };
    }

    return null;
  }, [phase, copy, current?.error, current?.operationSummary, error]);

  if (!view) return null;

  const steps = ["Sent", "Accepted", "Running", phase === "failed" ? "Failed" : "Done"];

  return (
    <div className={`rounded-xl border px-4 py-3 shadow-[var(--shadow-sm)] ${view.shell}`}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className={`h-2.5 w-2.5 rounded-full ${view.dot}`} />
            <div className={`text-sm font-semibold ${view.text}`}>{view.title}</div>
          </div>
          <p className="mt-1 text-xs text-[var(--color-text-muted)]">
            {target ? `${target} · ${view.description}` : view.description}
          </p>
        </div>
        <span className={`shrink-0 rounded-full border border-current/20 px-2 py-0.5 text-[11px] font-medium ${view.text}`}>
          {view.badge}
        </span>
      </div>

      <div className="mt-3 grid grid-cols-4 gap-2">
        {steps.map((step, index) => {
          const done = index <= view.activeStep;
          return (
            <div key={step} className="space-y-1">
              <div className={`h-1.5 rounded-full ${done ? "bg-current" : "bg-[var(--color-border)]"} ${view.text}`} />
              <div className="text-[10px] uppercase tracking-[0.12em] text-[var(--color-text-muted)]">
                {step}
              </div>
            </div>
          );
        })}
      </div>

      {current?.operationId && (
        <details className="mt-3 text-[11px] text-[var(--color-text-muted)]">
          <summary className="cursor-pointer select-none">Technical details</summary>
          <div className="mt-2 space-y-1 font-mono">
            <div>operation: {current.operationId}</div>
            {current.operationType && <div>type: {current.operationType}</div>}
            {current.operationStatus && <div>status: {current.operationStatus}</div>}
          </div>
        </details>
      )}
    </div>
  );
}
