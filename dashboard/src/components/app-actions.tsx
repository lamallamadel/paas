"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "./toast-provider";
import { useSession } from "next-auth/react";
import { canAccessUiAction } from "@/lib/ui-permissions";

export function AppActions({
  appName,
  readOnly,
}: {
  appName: string;
  readOnly: boolean;
}) {
  const router = useRouter();
  const { pushToast } = useToast();
  const { data: session } = useSession();
  const roles = session?.roles;

  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canDeploy = canAccessUiAction("deploy", roles);
  const canRestart = canAccessUiAction("restart", roles);

  const runAction = async (action: "deploy" | "restart") => {
    setPendingAction(action);
    setError(null);

    try {
      const response = await fetch(`/api/apps/${appName}/${action}`, {
        method: "POST",
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || `${action} failed`);
      }

      // Cache output for the Deployments > Build Output tab
      if (data.output) {
        sessionStorage.setItem(`deploy-output:${appName}`, data.output);
      }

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

  return (
    <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-5 lg:col-span-2">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
            Quick actions
          </h2>
          <p className="mt-2 text-sm text-[var(--color-text-muted)]">
            Actions are governed by RBAC and platform policy.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {canDeploy && (
            <ActionButton
              disabled={pendingAction !== null || readOnly}
              label={pendingAction === "deploy" ? "Deploying..." : "Deploy"}
              onClick={() => runAction("deploy")}
            />
          )}

          {canRestart && (
            <ActionButton
              disabled={pendingAction !== null || readOnly}
              label={pendingAction === "restart" ? "Restarting..." : "Restart"}
              onClick={() => runAction("restart")}
            />
          )}
        </div>
      </div>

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
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      disabled={disabled}
      onClick={onClick}
      className="px-3 py-2 rounded-lg border text-sm"
    >
      {label}
    </button>
  );
}
