"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { ProjectInfo } from "@/lib/types";
import { useToast } from "./toast-provider";
import { useSession } from "next-auth/react";
import { canAccessUiAction } from "@/lib/ui-permissions";
import {
  extractOperationSummary,
  isPendingOperation,
  type OperationSummaryInfo,
} from "@/lib/operation-result";
import { OperationSummary } from "./operation-summary";

export function ProjectSettingsView({ projectName }: { projectName: string }) {
  const router = useRouter();
  const { pushToast } = useToast();
  const { data: session } = useSession();
  const roles = session?.roles;
  const canDelete = canAccessUiAction("delete", roles);

  const [project, setProject] = useState<ProjectInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmName, setConfirmName] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [lastOperation, setLastOperation] = useState<OperationSummaryInfo | null>(null);

  useEffect(() => {
    fetch(`/api/projects/${projectName}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((data) => {
        if (data.error) throw new Error(data.error);
        setProject(data);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load"))
      .finally(() => setLoading(false));
  }, [projectName]);

  const handleDelete = async () => {
    if (confirmName !== projectName) return;
    setDeleting(true);
    setActionError(null);
    setLastOperation(null);
    try {
      const res = await fetch(`/api/projects/${projectName}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmName, purge: true }),
      });
      const data = await res.json();
      const operation = extractOperationSummary(data);
      if (!res.ok) throw new Error(data.error || "Delete failed");

      const pending = operation ? isPendingOperation(operation) : false;

      if (pending) {
        setLastOperation(operation);
        pushToast({
          kind: "success",
          title: "Project deletion accepted",
          description: operation?.operationId || "Operation accepted",
        });
        return;
      }

      pushToast({ kind: "success", title: "Project deleted", description: projectName });
      router.push("/projects");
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

  if (error || !project) {
    return (
      <>
        <OperationSummary
          operation={lastOperation}
          action="delete-project"
          target={projectName}
          requesting={deleting}
          error={actionError}
          onSucceeded={() => {
            pushToast({ kind: "success", title: "Project deleted", description: projectName });
            router.push("/projects");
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
        <p className="text-red-400">{error || "Project not found"}</p>
        </div>
      </>
    );
  }

  const hasApps = project.apps.length > 0;
  const hasServices = Object.keys(project.services).length > 0;
  const canDeleteProject = !hasApps && !hasServices;
  const quotas = project.quotas;

  const configFields = [
    { label: "Name", value: project.name },
    { label: "Namespace", value: project.namespace },
    { label: "Scope", value: project.scope },
    { label: "Display Name", value: project.displayName ?? "—" },
    { label: "Description", value: project.description ?? "—" },
    { label: "Contract", value: project.contract },
  ];

  return (
    <div className="space-y-6">
      <OperationSummary
        operation={lastOperation}
        action="delete-project"
        target={projectName}
        requesting={deleting}
        error={actionError}
        onSucceeded={() => {
          pushToast({ kind: "success", title: "Project deleted", description: projectName });
          router.push("/projects");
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
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--color-text-muted)]">Project Configuration</h3>
        </div>
        <div className="grid gap-4 p-4 md:grid-cols-2">
          {configFields.map((f) => (
            <div key={f.label} className={f.label === "Description" || f.label === "Contract" ? "col-span-2" : ""}>
              <label className="mb-1 block text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--color-text-muted)]">{f.label}</label>
              <div className="flex min-h-10 items-center rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-3 text-sm font-mono truncate">
                {f.value}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Quotas */}
      <div className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-sm)]">
        <div className="border-b border-[var(--color-border)] px-4 py-3">
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--color-text-muted)]">Resource Quotas</h3>
        </div>
        {quotas && Object.keys(quotas).length > 0 ? (
          <div className="grid gap-4 p-4 md:grid-cols-2">
            {Object.entries(quotas).map(([key, value]) => (
              <div key={key}>
                <label className="mb-1 block text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--color-text-muted)]">{key}</label>
                <div className="flex min-h-10 items-center rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-3 text-sm font-mono">
                  {value}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="p-8 text-center">
            <p className="text-sm text-[var(--color-text-muted)]">No resource quotas configured</p>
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
              <p className="text-sm font-medium">Delete Project</p>
              <p className="text-xs text-[var(--color-text-muted)] mt-0.5">
                Permanently removes this project, its namespace, and all associated resources.
              </p>
            </div>
            {canDelete && canDeleteProject && !showConfirm && (
              <button
                onClick={() => setShowConfirm(true)}
                className="px-3 py-1.5 rounded-lg border border-red-500/30 text-sm text-red-400 hover:bg-red-500/10 transition-colors"
              >
                Delete
              </button>
            )}
          </div>

          {!canDeleteProject && (
            <div className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3">
              <p className="text-sm text-amber-300">
                Cannot delete this project because it still has{" "}
                {hasApps && <span className="font-medium">{project.apps.length} app{project.apps.length !== 1 ? "s" : ""}</span>}
                {hasApps && hasServices && " and "}
                {hasServices && <span className="font-medium">{Object.keys(project.services).length} service{Object.keys(project.services).length !== 1 ? "s" : ""}</span>}
                . Remove all apps and services first.
              </p>
            </div>
          )}

          {showConfirm && (
            <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/5 p-4">
              <p className="text-sm text-[var(--color-text-muted)] mb-3">
                Type <span className="font-mono font-semibold text-[var(--color-text)]">{projectName}</span> to confirm deletion.
              </p>
              <div className="flex gap-2">
                <input
                  value={confirmName}
                  onChange={(e) => setConfirmName(e.target.value)}
                  placeholder={projectName}
                  className="flex-1 px-3 py-1.5 text-sm border border-[var(--color-border)] rounded-lg bg-[var(--color-bg)] text-[var(--color-text)] font-mono"
                />
                <button
                  onClick={handleDelete}
                  disabled={confirmName !== projectName || deleting}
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

          {!canDelete && canDeleteProject && (
            <p className="mt-2 text-xs text-[var(--color-text-muted)]">
              You do not have permission to delete projects.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
