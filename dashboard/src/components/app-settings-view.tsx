"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { AppInfo, EnvVar } from "@/lib/types";
import { useToast } from "./toast-provider";
import { useSession } from "next-auth/react";
import { canAccessUiAction } from "@/lib/ui-permissions";
import {
  extractOperationSummary,
  isPendingOperation,
  type OperationSummaryInfo,
} from "@/lib/operation-result";
import { OperationSummary } from "./operation-summary";

export function AppSettingsView({ appName, projectName }: { appName: string; projectName?: string }) {
  const router = useRouter();
  const { pushToast } = useToast();
  const { data: session } = useSession();
  const roles = session?.roles;
  const canDelete = canAccessUiAction("delete", roles);

  const [app, setApp] = useState<AppInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmName, setConfirmName] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [lastOperation, setLastOperation] = useState<OperationSummaryInfo | null>(null);

  useEffect(() => {
    fetch(`/api/apps/${appName}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((data) => {
        if (data.error) throw new Error(data.error);
        setApp(data);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load"))
      .finally(() => setLoading(false));
  }, [appName]);

  const handleDelete = async () => {
    if (confirmName !== appName) return;
    setDeleting(true);
    setActionError(null);
    setLastOperation(null);
    try {
      const res = await fetch(`/api/apps/${appName}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmName, purge: true }),
      });
      const data = await res.json();
      const operation = extractOperationSummary(data);
      if (!res.ok) throw new Error(data.error || "Delete failed");

      if (operation && isPendingOperation(operation)) {
        setLastOperation(operation);
        pushToast({
          kind: "success",
          title: "Application deletion accepted",
          description: operation?.operationId || "Operation accepted",
        });
        return;
      }

      pushToast({ kind: "success", title: "Application deleted", description: appName });
      router.push(projectName ? `/projects/${projectName}/apps` : "/projects");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Delete failed";
      setActionError(message);
      pushToast({
        kind: "error",
        title: "Delete failed",
        description: message,
      });
    } finally {
      setDeleting(false);
      setShowConfirm(false);
      setConfirmName("");
    }
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-12 text-center shadow-[var(--shadow-sm)]">
        <div className="inline-block w-5 h-5 border-2 border-[var(--color-accent)] border-t-transparent rounded-full animate-spin" />
        <p className="mt-3 text-sm text-[var(--color-text-muted)]">Loading settings...</p>
      </div>
    );
  }

  if (error || !app) {
    return (
      <>
        <OperationSummary
          operation={lastOperation}
          action="delete-app"
          target={appName}
          requesting={deleting}
          error={actionError}
          onSucceeded={() => {
            pushToast({ kind: "success", title: "Application deleted", description: appName });
            router.push(projectName ? `/projects/${projectName}/apps` : "/projects");
          }}
          onFailed={(operation) => {
            pushToast({
              kind: "error",
              title: "Delete failed",
              description: operation.error || operation.operationSummary || "Delete failed",
            });
          }}
        />

        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-6 text-center shadow-[var(--shadow-sm)]">
        <p className="text-red-400">{error || "App not found"}</p>
        </div>
      </>
    );
  }

  const envVars = app.env ?? [];

  const configFields = [
    { label: "Name", value: app.name },
    { label: "Image", value: app.image },
    { label: "Port", value: app.port ? String(app.port) : "auto" },
    { label: "Health Path", value: app.healthPath ?? "/" },
    { label: "Replicas", value: String(app.replicas ?? 1) },
    { label: "Profile", value: app.profile },
  ];

  return (
    <div className="space-y-6">
      <OperationSummary
        operation={lastOperation}
        action="delete-app"
        target={appName}
        requesting={deleting}
        error={actionError}
        onSucceeded={() => {
          pushToast({ kind: "success", title: "Application deleted", description: appName });
          router.push(projectName ? `/projects/${projectName}/apps` : "/projects");
        }}
        onFailed={(operation) => {
          pushToast({
            kind: "error",
            title: "Delete failed",
            description: operation.error || operation.operationSummary || "Delete failed",
          });
        }}
      />

      {/* Configuration */}
      <div className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-sm)]">
        <div className="border-b border-[var(--color-border)] px-4 py-3">
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--color-text-muted)]">App Configuration</h3>
        </div>
        <div className="grid gap-4 p-4 md:grid-cols-2">
          {configFields.map((f) => (
            <div key={f.label}>
              <label className="mb-1 block text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--color-text-muted)]">{f.label}</label>
              <div className="flex min-h-10 items-center rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-3 text-sm font-mono truncate">
                {f.value}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Environment Variables */}
      <div className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-sm)]">
        <div className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-3">
          <div>
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--color-text-muted)]">Environment Variables</h3>
            <p className="text-xs text-[var(--color-text-muted)] mt-0.5">
              {envVars.length} variable{envVars.length !== 1 ? "s" : ""}
              {" · "}
              {envVars.filter((e) => e.valueFrom).length} secret
            </p>
          </div>
        </div>

        {/* Header row */}
        <div className="flex items-center gap-2 border-b border-[var(--color-border)] bg-[var(--color-bg)] px-4 py-2">
          <span className="w-48 text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--color-text-muted)]">Key</span>
          <span className="flex-1 text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--color-text-muted)]">Value</span>
        </div>

        {envVars.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-sm text-[var(--color-text-muted)]">No environment variables yet</p>
          </div>
        ) : (
          <div>
            {envVars.map((env) => (
              <EnvVarRow key={env.name} envVar={env} />
            ))}
          </div>
        )}

        {envVars.length > 0 && (
          <div className="px-4 py-3 border-t border-[var(--color-border)] flex items-center gap-2">
            <svg className="w-3.5 h-3.5 text-amber-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <span className="text-xs text-[var(--color-text-muted)]">
              Changes take effect on next deployment.
            </span>
          </div>
        )}
      </div>

      {/* Danger Zone */}
      <div className="overflow-hidden rounded-xl border border-red-500/30 bg-[var(--color-surface)] shadow-[var(--shadow-sm)]">
        <div className="px-4 py-3 border-b border-red-500/30">
          <h3 className="text-sm font-medium text-red-400">Danger Zone</h3>
        </div>
        <div className="p-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium">Delete Application</p>
              <p className="text-xs text-[var(--color-text-muted)] mt-0.5">
                Permanently removes this application, all deployments, and environment variables.
              </p>
            </div>
            {canDelete && !showConfirm && (
              <button
                onClick={() => setShowConfirm(true)}
                className="px-3 py-1.5 rounded-lg border border-red-500/30 text-sm text-red-400 hover:bg-red-500/10 transition-colors"
              >
                Delete
              </button>
            )}
          </div>

          {showConfirm && (
            <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/5 p-4">
              <p className="text-sm text-[var(--color-text-muted)] mb-3">
                Type <span className="font-mono font-semibold text-[var(--color-text)]">{appName}</span> to confirm deletion.
              </p>
              <div className="flex gap-2">
                <input
                  value={confirmName}
                  onChange={(e) => setConfirmName(e.target.value)}
                  placeholder={appName}
                  className="flex-1 px-3 py-1.5 text-sm border border-[var(--color-border)] rounded-lg bg-[var(--color-bg)] text-[var(--color-text)] font-mono"
                />
                <button
                  onClick={handleDelete}
                  disabled={confirmName !== appName || deleting}
                  className="px-3 py-1.5 rounded-lg text-sm font-medium bg-red-600 text-white hover:bg-red-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  {deleting ? "Deleting..." : "Confirm Delete"}
                </button>
                <button
                  onClick={() => { setShowConfirm(false); setConfirmName(""); }}
                  className="px-3 py-1.5 rounded-lg text-sm border border-[var(--color-border)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {!canDelete && (
            <p className="mt-2 text-xs text-[var(--color-text-muted)]">
              You do not have permission to delete applications.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function EnvVarRow({ envVar }: { envVar: EnvVar }) {
  const isSecret = Boolean(envVar.valueFrom);
  const displayValue = isSecret
    ? `secret:${envVar.valueFrom!.secretKeyRef.name}/${envVar.valueFrom!.secretKeyRef.key}`
    : envVar.value ?? "";

  return (
    <div className="flex items-center gap-2 border-b border-[var(--color-border)] px-4 py-2.5 last:border-b-0">
      <span className="w-48 truncate text-sm font-mono">{envVar.name}</span>
      <span className="flex-1 truncate text-sm font-mono text-[var(--color-text-muted)]">
        {isSecret ? (
          <span className="inline-flex items-center gap-1.5">
            <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
            </svg>
            {displayValue}
          </span>
        ) : (
          displayValue
        )}
      </span>
    </div>
  );
}
