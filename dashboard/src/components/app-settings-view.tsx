"use client";

import type { AppInfo } from "@/lib/types";
import { usePolled } from "@/lib/use-polled";
import { AppVariablesSection } from "./app-variables-section";
import { DeployHookSection } from "./deploy-hook-section";
import { DeleteSection } from "./delete-section";
import { Details } from "./detail";
import { ErrorPanel, LoadingPanel } from "./ui-state";

export function AppSettingsView({ appName, projectName }: { appName: string; projectName: string }) {
  const { data: app, error, reload } = usePolled<AppInfo>(
    `/api/apps/${appName}`,
    "Les paramètres n’ont pas pu être chargés.",
    0
  );

  if (!app) return error ? <ErrorPanel message={error} onRetry={reload} /> : <LoadingPanel />;

  const { requests, limits } = app.resources ?? {};
  const range = (from?: string, to?: string) => [from && `${from} réservé`, to && `${to} maximum`].filter(Boolean).join(", ");

  return (
    <div className="space-y-10">
      <div>
        <h1 className="text-[28px] font-semibold leading-tight">Paramètres</h1>
        <p className="mt-1.5 text-sm text-[var(--color-text-muted)]">
          Définis dans <code className="font-mono text-[13px]">{app.contract.split("/").pop()}</code>. Seuls les
          secrets se modifient ici.
        </p>
      </div>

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

      <AppVariablesSection app={app} onChanged={reload} />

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
