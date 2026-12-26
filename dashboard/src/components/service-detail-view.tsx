"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { ServiceInfoPayload } from "@/lib/types";
import { KeycloakThemePreview } from "@/components/keycloak-theme-preview";
import {
  extractOperationSummary,
  isPendingOperation,
  type OperationSummaryInfo,
} from "@/lib/operation-result";
import { OperationSummary } from "./operation-summary";

const STATUS_STYLES: Record<string, { badge: string; dot: string; label: string }> = {
  running: { badge: "bg-emerald-500/10 text-emerald-300 border-emerald-500/20", dot: "bg-emerald-500", label: "Running" },
  configured: { badge: "bg-sky-500/10 text-sky-300 border-sky-500/20", dot: "bg-sky-500", label: "Configured" },
  degraded: { badge: "bg-amber-500/10 text-amber-300 border-amber-500/20", dot: "bg-amber-500", label: "Degraded" },
  not_deployed: { badge: "bg-zinc-500/10 text-zinc-400 border-zinc-500/20", dot: "bg-zinc-500", label: "Not Deployed" },
  unknown: { badge: "bg-zinc-500/10 text-zinc-400 border-zinc-500/20", dot: "bg-zinc-500", label: "Unknown" },
};

const MODE_STYLES: Record<string, string> = {
  dedicated: "bg-violet-500/10 text-violet-300 border-violet-500/20",
  shared: "bg-sky-500/10 text-sky-300 border-sky-500/20",
};

export function ServiceDetailView({
  projectName,
  serviceType,
}: {
  projectName: string;
  serviceType: string;
}) {
  const router = useRouter();
  const [info, setInfo] = useState<ServiceInfoPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Attach dialog
  const [showAttach, setShowAttach] = useState(false);
  const [attachApp, setAttachApp] = useState("");
  const [attachAlias, setAttachAlias] = useState("");
  const [attaching, setAttaching] = useState(false);

  // Detach
  const [detaching, setDetaching] = useState<string | null>(null);

  // Delete
  const [showDelete, setShowDelete] = useState(false);
  const [confirmName, setConfirmName] = useState("");
  const [deleting, setDeleting] = useState(false);

  // Action error (replaces alert())
  const [actionError, setActionError] = useState<string | null>(null);
  const [lastAction, setLastAction] = useState<"delete-service" | "attach-service" | "detach-service" | null>(null);
  const [lastOperation, setLastOperation] = useState<OperationSummaryInfo | null>(null);

  const prevRef = useRef("");

  const fetchInfo = useCallback(async () => {
    try {
      const res = await fetch(`/api/projects/${projectName}/services/${serviceType}`);
      if (!res.ok) throw new Error(await res.text());
      const data: ServiceInfoPayload = await res.json();

      const sig = JSON.stringify(data);
      if (sig !== prevRef.current) {
        prevRef.current = sig;
        setInfo(data);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load service");
    } finally {
      setLoading(false);
    }
  }, [projectName, serviceType]);

  useEffect(() => {
    fetchInfo();
    const id = setInterval(() => {
      if (document.visibilityState === "visible") fetchInfo();
    }, 15000);
    return () => clearInterval(id);
  }, [fetchInfo]);

  async function handleAttach() {
    if (!attachApp) return;
    setAttaching(true);
    setLastAction("attach-service");
    setLastOperation(null);
    try {
      const res = await fetch(
        `/api/projects/${projectName}/services/${serviceType}/attach`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ appName: attachApp, alias: attachAlias || undefined }),
        }
      );
      const data = await res.json();
      const operation = extractOperationSummary(data);
      if (!data.success) throw new Error(data.error);
      if (operation && isPendingOperation(operation)) {
        setLastOperation(operation);
        setActionError(null);
        return;
      }
      setShowAttach(false);
      setAttachApp("");
      setAttachAlias("");
      setActionError(null);
      fetchInfo();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Attach failed");
    } finally {
      setAttaching(false);
    }
  }

  async function handleDetach(appName: string) {
    setDetaching(appName);
    setLastAction("detach-service");
    setLastOperation(null);
    try {
      const res = await fetch(
        `/api/projects/${projectName}/services/${serviceType}/detach`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ appName }),
        }
      );
      const data = await res.json();
      const operation = extractOperationSummary(data);
      if (!data.success) throw new Error(data.error);
      if (operation && isPendingOperation(operation)) {
        setLastOperation(operation);
        setActionError(null);
        return;
      }
      setActionError(null);
      fetchInfo();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Detach failed");
    } finally {
      setDetaching(null);
    }
  }

  async function handleDelete() {
    setDeleting(true);
    setLastAction("delete-service");
    setLastOperation(null);
    try {
      const res = await fetch(
        `/api/projects/${projectName}/services/${serviceType}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      const operation = extractOperationSummary(data);
      if (!data.success) throw new Error(data.error);

      if (operation && isPendingOperation(operation)) {
        setLastOperation(operation);
        setActionError(null);
        return;
      }

      router.push(`/projects/${projectName}/services`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Delete failed");
      setDeleting(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-[var(--color-border)] border-t-[var(--color-accent)]" />
      </div>
    );
  }

  if (error || !info) {
    return (
      <div className="rounded-lg border border-red-500/30 bg-red-500/5 p-6 text-center text-red-300">
        {error || "Service not found"}
      </div>
    );
  }

  const status = STATUS_STYLES[info.status] || STATUS_STYLES.unknown;
  const availableApps = (info.allApps || []).filter((a) => !info.attachedApps.includes(a));

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--color-accent)]/10 text-lg font-bold text-[var(--color-accent)]">
            {info.icon}
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-semibold">{info.label}</h2>
              <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${MODE_STYLES[info.mode]}`}>
                {info.mode}
              </span>
              <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${status.badge}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${status.dot} animate-pulse`} />
                {status.label}
              </span>
            </div>
            <p className="mt-0.5 text-sm text-[var(--color-text-muted)]">
              {info.category} service in {info.namespace}
            </p>
          </div>
        </div>
      </div>

      {/* Warnings */}
      {info.warnings.length > 0 && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-sm text-amber-300">
          {info.warnings.map((w, i) => (
            <p key={i}>{w}</p>
          ))}
        </div>
      )}

      <OperationSummary
        operation={lastOperation}
        action={lastAction || "operation"}
        target={serviceType}
        requesting={attaching || deleting || detaching !== null}
        error={actionError}
        onSucceeded={() => {
          if (deleting) {
            router.push(`/projects/${projectName}/services`);
          } else {
            fetchInfo();
          }
        }}
        onFailed={(operation) => {
          setActionError(operation.error || operation.operationSummary || "Operation failed");
        }}
      />

      {/* Action error banner */}
      {actionError && (
        <div className="flex items-center justify-between rounded-lg border border-red-500/30 bg-red-500/5 px-4 py-3 text-sm text-red-300">
          <span>{actionError}</span>
          <button onClick={() => setActionError(null)} className="ml-3 text-red-400 hover:text-red-300">&times;</button>
        </div>
      )}

      {serviceType === "keycloak" && (
        <KeycloakThemePreview projectName={projectName} apps={info.allApps || []} />
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Connection Info */}
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
          <div className="border-b border-[var(--color-border)] px-4 py-3">
            <h3 className="text-sm font-medium">Connection Info</h3>
          </div>
          <div className="p-4 space-y-2">
            {info.connection.host && (
              <InfoRow label="Host" value={info.connection.host} mono />
            )}
            {info.connection.port && (
              <InfoRow label="Port" value={String(info.connection.port)} mono />
            )}
            {info.connection.database && (
              <InfoRow label="Database" value={info.connection.database} mono />
            )}
            {info.connection.internalUrl && (
              <InfoRow label="Internal URL" value={info.connection.internalUrl} mono />
            )}
            {info.connection.clusterIP && (
              <InfoRow label="Cluster IP" value={info.connection.clusterIP} mono />
            )}
            {info.connection.secretName && (
              <InfoRow label="Secret" value={info.connection.secretName} mono />
            )}
            {info.connection.endpoint && (
              <InfoRow label="Endpoint" value={info.connection.endpoint} mono />
            )}
            {info.connection.bucket && (
              <InfoRow label="Bucket" value={info.connection.bucket} mono />
            )}
          </div>
        </div>

        {/* Configuration */}
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
          <div className="border-b border-[var(--color-border)] px-4 py-3">
            <h3 className="text-sm font-medium">Configuration</h3>
          </div>
          <div className="p-4 space-y-2">
            {info.image && <InfoRow label="Image" value={info.image} mono />}
            {info.storage && <InfoRow label="Storage" value={info.storage} />}
            {info.resources?.requests?.cpu && (
              <InfoRow label="CPU Request" value={info.resources.requests.cpu} />
            )}
            {info.resources?.requests?.memory && (
              <InfoRow label="Memory Request" value={info.resources.requests.memory} />
            )}
            {info.resources?.limits?.cpu && (
              <InfoRow label="CPU Limit" value={info.resources.limits.cpu} />
            )}
            {info.resources?.limits?.memory && (
              <InfoRow label="Memory Limit" value={info.resources.limits.memory} />
            )}
          </div>
        </div>

        {/* Connection Variables */}
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
          <div className="border-b border-[var(--color-border)] px-4 py-3">
            <h3 className="text-sm font-medium">Environment Variables</h3>
            <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
              Injected when attached to an app
            </p>
          </div>
          <div className="p-4">
            <div className="space-y-1">
              {info.connectionVars.map((v) => (
                <div
                  key={v}
                  className="rounded-md bg-[var(--color-bg)] px-3 py-1.5 font-mono text-xs text-[var(--color-text-muted)]"
                >
                  {v}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Attached Apps */}
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
          <div className="border-b border-[var(--color-border)] px-4 py-3 flex items-center justify-between">
            <h3 className="text-sm font-medium">
              Attached Apps ({info.attachedApps.length})
            </h3>
            {availableApps.length > 0 && (
              <button
                onClick={() => setShowAttach(true)}
                className="rounded-md bg-[var(--color-accent)] px-2.5 py-1 text-xs font-medium text-[var(--color-text-inverse)] hover:opacity-90"
              >
                + Attach
              </button>
            )}
          </div>
          <div className="p-4">
            {info.attachedApps.length === 0 ? (
              <p className="text-sm text-[var(--color-text-muted)]">
                No apps attached.{" "}
                {availableApps.length > 0 && (
                  <button
                    onClick={() => setShowAttach(true)}
                    className="text-[var(--color-accent)] hover:underline"
                  >
                    Attach one
                  </button>
                )}
              </p>
            ) : (
              <div className="space-y-2">
                {info.attachedApps.map((app) => (
                  <div
                    key={app}
                    className="flex items-center justify-between rounded-md bg-[var(--color-bg)] px-3 py-2"
                  >
                    <span className="text-sm font-medium">{app}</span>
                    <button
                      onClick={() => handleDetach(app)}
                      disabled={detaching === app}
                      className="text-xs text-red-400 hover:text-red-300 disabled:opacity-50"
                    >
                      {detaching === app ? "Detaching..." : "Detach"}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Pods (dedicated mode only) */}
      {info.mode === "dedicated" && info.pods.length > 0 && (
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
          <div className="border-b border-[var(--color-border)] px-4 py-3">
            <h3 className="text-sm font-medium">Pods</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--color-border)] text-xs text-[var(--color-text-muted)]">
                  <th className="px-4 py-2 font-medium">Name</th>
                  <th className="px-4 py-2 font-medium">Phase</th>
                  <th className="px-4 py-2 font-medium">Ready</th>
                  <th className="px-4 py-2 font-medium">Restarts</th>
                </tr>
              </thead>
              <tbody>
                {info.pods.map((pod) => (
                  <tr key={pod.name} className="border-b border-[var(--color-border)] last:border-none">
                    <td className="px-4 py-2 font-mono text-xs">{pod.name}</td>
                    <td className="px-4 py-2">{pod.phase}</td>
                    <td className="px-4 py-2">
                      <span className={`inline-block h-2 w-2 rounded-full ${pod.ready ? "bg-emerald-500" : "bg-red-500"}`} />
                    </td>
                    <td className="px-4 py-2">{pod.restarts}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Danger Zone */}
      <div className="rounded-lg border border-red-500/30 bg-red-500/5">
        <div className="border-b border-red-500/20 px-4 py-3">
          <h3 className="text-sm font-medium text-red-300">Danger Zone</h3>
        </div>
        <div className="p-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium">Remove Service</p>
              <p className="text-xs text-[var(--color-text-muted)]">
                Remove {info.label} from this project. Cannot undo.
              </p>
            </div>
            <button
              onClick={() => setShowDelete(true)}
              disabled={info.attachedApps.length > 0}
              className="rounded-md border border-red-500/30 px-3 py-1.5 text-xs font-medium text-red-400 hover:bg-red-500/10 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Remove Service
            </button>
          </div>
          {info.attachedApps.length > 0 && (
            <p className="mt-2 text-xs text-amber-400">
              Detach all apps before removing this service.
            </p>
          )}
        </div>
      </div>

      {/* Attach Dialog */}
      {showAttach && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="w-full max-w-md rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-6 shadow-xl">
            <h3 className="text-lg font-semibold">Attach {info.label}</h3>
            <p className="mt-1 text-sm text-[var(--color-text-muted)]">
              Select an app to attach this service to. Connection environment variables will be injected.
            </p>
            <div className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-[var(--color-text-muted)]">App</label>
                <select
                  value={attachApp}
                  onChange={(e) => setAttachApp(e.target.value)}
                  className="mt-1 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-sm"
                >
                  <option value="">Select an app...</option>
                  {availableApps.map((a) => (
                    <option key={a} value={a}>{a}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--color-text-muted)]">
                  Alias (optional)
                </label>
                <input
                  value={attachAlias}
                  onChange={(e) => setAttachAlias(e.target.value)}
                  placeholder="e.g. REPORTING_DB"
                  className="mt-1 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-sm"
                />
                <p className="mt-1 text-xs text-[var(--color-text-faint)]">
                  Custom env var prefix for this attachment
                </p>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <button
                onClick={() => { setShowAttach(false); setAttachApp(""); setAttachAlias(""); }}
                className="rounded-md border border-[var(--color-border)] px-3 py-1.5 text-sm"
              >
                Cancel
              </button>
              <button
                onClick={handleAttach}
                disabled={!attachApp || attaching}
                className="rounded-md bg-[var(--color-accent)] px-3 py-1.5 text-sm font-medium text-[var(--color-text-inverse)] hover:opacity-90 disabled:opacity-50"
              >
                {attaching ? "Attaching..." : "Attach"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Dialog */}
      {showDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="w-full max-w-md rounded-lg border border-red-500/30 bg-[var(--color-surface)] p-6 shadow-xl">
            <h3 className="text-lg font-semibold text-red-300">Remove {info.label}</h3>
            <p className="mt-2 text-sm text-[var(--color-text-muted)]">
              This will remove the {info.label} service from project <strong>{projectName}</strong>.
              Type <strong>{serviceType}</strong> to confirm.
            </p>
            <input
              value={confirmName}
              onChange={(e) => setConfirmName(e.target.value)}
              placeholder={serviceType}
              className="mt-3 w-full rounded-md border border-red-500/30 bg-[var(--color-bg)] px-3 py-2 text-sm"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                onClick={() => { setShowDelete(false); setConfirmName(""); }}
                className="rounded-md border border-[var(--color-border)] px-3 py-1.5 text-sm"
              >
                Cancel
              </button>
              <button
                onClick={handleDelete}
                disabled={confirmName !== serviceType || deleting}
                className="rounded-md bg-red-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
              >
                {deleting ? "Removing..." : "Remove Service"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function InfoRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-xs text-[var(--color-text-muted)]">{label}</span>
      <span className={`text-sm ${mono ? "font-mono text-xs" : ""} text-right truncate max-w-[60%]`}>
        {value}
      </span>
    </div>
  );
}
