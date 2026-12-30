"use client";

import { useSession } from "next-auth/react";
import { appHealth, type HealthState } from "@/lib/project-health";
import type { AppInfo } from "@/lib/types";
import { canAccessUiAction } from "@/lib/ui-permissions";
import { useAppAction } from "@/lib/use-app-action";
import { panel, primaryButton, secondaryButton, sectionTitle } from "./detail";
import { OperationSummary } from "./operation-summary";

const ADVICE: Record<HealthState, string> = {
  idle: "Cette application n’est pas encore déployée.",
  running: "L’application fonctionne. Redéployez-la pour appliquer une nouvelle configuration.",
  pending: "L’application est partiellement disponible. Si cela dure, lisez ses logs avant de la redémarrer.",
  error: "L’application ne répond pas. Lisez ses logs, puis redémarrez-la ou redéployez-la.",
  unknown: "L’état de l’application n’est pas connu pour le moment.",
};

export function AppActions({ app, onChanged }: { app: AppInfo; onChanged: () => void }) {
  const { data: session } = useSession();
  const { run, requesting, summary } = useAppAction(app.name, onChanged);
  const { state } = appHealth(app);
  const canDeploy = canAccessUiAction("deploy", session?.roles);
  const canRestart = canAccessUiAction("restart", session?.roles) && state !== "idle";

  return (
    <div className={`space-y-4 p-5 lg:col-span-2 ${panel}`}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className={sectionTitle}>Actions rapides</h2>
          <p className="mt-2 text-sm text-[var(--color-text-muted)]">{ADVICE[state]}</p>
        </div>

        <div className="flex flex-wrap gap-2">
          {canDeploy && (
            <button
              type="button"
              disabled={requesting}
              onClick={() => run("deploy")}
              className={state === "idle" ? primaryButton : secondaryButton}
            >
              {state === "idle" ? "Déployer" : "Redéployer"}
            </button>
          )}
          {canRestart && (
            <button
              type="button"
              disabled={requesting}
              onClick={() => run("restart")}
              className={state === "error" || state === "pending" ? primaryButton : secondaryButton}
            >
              Redémarrer
            </button>
          )}
        </div>
      </div>

      <OperationSummary {...summary} />
    </div>
  );
}
