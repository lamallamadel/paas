"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useToast } from "./toast-provider";

export function AppActions({
  appName,
  readOnly,
}: {
  appName: string;
  readOnly: boolean;
}) {
  const router = useRouter();
  const { pushToast } = useToast();
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [output, setOutput] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [confirmName, setConfirmName] = useState("");

  const runAction = async (action: "deploy" | "restart") => {
    setPendingAction(action);
    setError(null);
    setOutput("");
    try {
      const response = await fetch(`/api/apps/${appName}/${action}`, {
        method: "POST",
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || `${action} failed`);
      }
      setOutput(data.output || `${action} completed`);
      pushToast({
        kind: "success",
        title: action === "deploy" ? "Deploy completed" : "Restart completed",
        description: appName,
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

  const deleteApplication = async () => {
    setPendingAction("delete");
    setError(null);
    setOutput("");
    try {
      const response = await fetch(`/api/apps/${appName}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmName }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Delete failed");
      }
      pushToast({
        kind: "success",
        title: "Application deleted",
        description: appName,
      });
      router.push("/");
      router.refresh();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Delete failed";
      setError(message);
      pushToast({
        kind: "error",
        title: "Delete failed",
        description: message,
      });
    } finally {
      setPendingAction(null);
      setConfirmingDelete(false);
      setConfirmName("");
    }
  };

  return (
    <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-5 lg:col-span-2">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-[var(--color-text-muted)] uppercase tracking-wide">
            Quick actions
          </h2>
          <p className="mt-2 text-sm text-[var(--color-text-muted)]">
            {readOnly
              ? "Dashboard is read-only here. You can inspect diff and doctor output, but write actions are disabled."
              : "Deploy, restart, diff or inspect the doctor output without leaving the dashboard."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ActionButton
            disabled={pendingAction !== null || readOnly}
            label={pendingAction === "deploy" ? "Deploying..." : "Deploy"}
            onClick={() => runAction("deploy")}
          />
          <ActionButton
            disabled={pendingAction !== null || readOnly}
            label={pendingAction === "restart" ? "Restarting..." : "Restart"}
            onClick={() => runAction("restart")}
          />
          <LinkButton href={`/apps/${appName}/diff`} label="Diff" />
          <LinkButton href={`/apps/${appName}/doctor`} label="Doctor" />
          <button
            disabled={pendingAction !== null || readOnly}
            onClick={() => setConfirmingDelete(true)}
            className="px-3 py-2 rounded-lg border border-red-500/30 text-sm text-red-300 hover:bg-red-500/10 disabled:opacity-50"
          >
            Delete
          </button>
        </div>
      </div>

      {error && (
        <div className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {output && (
        <div className="mt-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-4">
          <pre className="whitespace-pre-wrap break-all text-sm text-[var(--color-text-muted)]">
            {output}
          </pre>
        </div>
      )}

      {confirmingDelete && (
        <div className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 p-4">
          <p className="text-sm text-red-200">
            Type <strong>{appName}</strong> to confirm deletion.
          </p>
          <input
            value={confirmName}
            onChange={(event) => setConfirmName(event.target.value)}
            className="mt-3 w-full rounded-lg border border-red-500/30 bg-[var(--color-bg)] px-3 py-2 text-sm"
            placeholder={appName}
          />
          <div className="mt-3 flex gap-2">
            <button
              disabled={confirmName !== appName || pendingAction !== null}
              onClick={deleteApplication}
              className="px-3 py-2 rounded-lg bg-red-500 text-sm text-white disabled:opacity-50"
            >
              Confirm delete
            </button>
            <button
              onClick={() => {
                setConfirmingDelete(false);
                setConfirmName("");
              }}
              className="px-3 py-2 rounded-lg border border-[var(--color-border)] text-sm text-[var(--color-text-muted)]"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function ActionButton({
  label,
  onClick,
  disabled,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      disabled={disabled}
      onClick={onClick}
      className="px-3 py-2 rounded-lg border border-[var(--color-border)] text-sm text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] disabled:opacity-50"
    >
      {label}
    </button>
  );
}

function LinkButton({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      className="px-3 py-2 rounded-lg border border-[var(--color-border)] text-sm text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
    >
      {label}
    </Link>
  );
}
