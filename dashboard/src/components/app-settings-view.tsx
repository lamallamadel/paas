"use client";

import { useState } from "react";
import type { AppInfo } from "@/lib/types";
import { useAccess } from "@/lib/use-access";
import { useAppAction } from "@/lib/use-app-action";
import { usePolled } from "@/lib/use-polled";
import { AppVariablesSection } from "./app-variables-section";
import { DeployHookSection } from "./deploy-hook-section";
import { DeleteSection } from "./delete-section";
import { Details, primaryButton, secondaryButton } from "./detail";
import { EditAppDialog } from "./edit-app-dialog";
import { OperationSummary } from "./operation-summary";
import { ErrorPanel, LoadingPanel } from "./ui-state";

export function AppSettingsView({ appName, projectName }: { appName: string; projectName: string }) {
  const { data: app, error, reload } = usePolled<AppInfo>(
    `/api/apps/${appName}`,
    "Les paramètres n’ont pas pu être chargés.",
    0
  );
  const { can } = useAccess({ app: appName });
  const [editing, setEditing] = useState(false);
  const [changed, setChanged] = useState(false);
  const { run, requesting, summary } = useAppAction(appName, () => {
    setChanged(false);
    void reload();
  });
  const saved = () => {
    setChanged(true);
    return reload();
  };

  if (!app) return error ? <ErrorPanel message={error} onRetry={reload} /> : <LoadingPanel />;

  const { requests, limits } = app.resources ?? {};
  const range = (from?: string, to?: string) => [from && `${from} réservé`, to && `${to} maximum`].filter(Boolean).join(", ");

  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-semibold leading-tight">Paramètres</h1>
          <p className="mt-1.5 text-sm text-[var(--color-text-muted)]">
            Une modification s’applique au prochain déploiement.
          </p>
        </div>
        {can("settings") && (
          <button type="button" onClick={() => setEditing(true)} className={secondaryButton}>
            Modifier
          </button>
        )}
      </div>

      <div className="space-y-4 empty:hidden">
        {changed && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <p>Enregistré. L’application l’utilisera après son prochain déploiement.</p>
            <button type="button" disabled={requesting} onClick={() => run("deploy")} className={primaryButton}>
              Déployer maintenant
            </button>
          </div>
        )}
        <OperationSummary {...summary} />
      </div>
      <EditAppDialog app={app} open={editing} onClose={() => setEditing(false)} onSaved={saved} />

      <Details
        title="Application"
        rows={[
          ["Image", app.image && <code className="text-[13px]">{app.image}</code>],
          ["Port", app.port],
          ["Chemin du contrôle de santé", app.healthPath && <code className="text-[13px]">{app.healthPath}</code>],
          ["Nom d’hôte", app.ingress?.host],
          ["Instances", app.replicas ?? 1],
          ["CPU", range(requests?.cpu, limits?.cpu)],
          ["Mémoire", range(requests?.memory, limits?.memory)],
        ]}
      />

      <AppVariablesSection app={app} onSaved={saved} />

      <DeployHookSection appName={appName} />

      <DeleteSection
        kind="app"
        name={appName}
        after={`/projects/${projectName}/apps`}
        consequence="L’application, ses volumes et son contrat seront effacés. Le reste du projet n’est pas touché."
      />
    </div>
  );
}
