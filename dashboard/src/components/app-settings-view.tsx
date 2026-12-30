"use client";

import { appVariables } from "@/lib/app-variables";
import type { AppInfo, EnvVar } from "@/lib/types";
import { usePolled } from "@/lib/use-polled";
import { DeleteSection } from "./delete-section";
import { DeployHookSection } from "./deploy-hook-section";
import { panel, sectionTitle } from "./detail";
import { ErrorPanel, LoadingPanel } from "./ui-state";

export function AppSettingsView({ appName, projectName }: { appName: string; projectName: string }) {
  const { data: app, error, reload } = usePolled<AppInfo>(
    `/api/apps/${appName}`,
    "Les paramètres n’ont pas pu être chargés.",
    0
  );

  if (!app) return error ? <ErrorPanel message={error} onRetry={reload} /> : <LoadingPanel message="Lecture des paramètres…" />;

  const envVars = appVariables(app);
  const secrets = envVars.filter((e) => e.valueFrom).length;
  const { requests, limits } = app.resources ?? {};

  const configFields = [
    { label: "Nom", value: app.name },
    { label: "Image", value: app.image },
    { label: "Port", value: app.port ? String(app.port) : "—" },
    { label: "Adresse", value: app.ingress?.host ?? "Interne au cluster" },
    { label: "Chemin de santé", value: app.healthPath ?? "—" },
    { label: "Instances", value: String(app.replicas ?? 1) },
    { label: "CPU réservé / maximum", value: `${requests?.cpu ?? "—"} / ${limits?.cpu ?? "—"}` },
    { label: "Mémoire réservée / maximum", value: `${requests?.memory ?? "—"} / ${limits?.memory ?? "—"}` },
  ];

  return (
    <div className="space-y-6">
      {/* Configuration */}
      <div className={`overflow-hidden ${panel}`}>
        <div className="border-b border-[var(--color-border)] px-4 py-3">
          <h3 className={sectionTitle}>Configuration</h3>
          <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
            Définie dans {app.contract.split("/").pop()}. Elle ne se modifie pas encore depuis le dashboard.
          </p>
        </div>
        <div className="grid gap-4 p-4 md:grid-cols-2">
          {configFields.map((f) => (
            <div key={f.label}>
              <div className="mb-1 block text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--color-text-muted)]">{f.label}</div>
              <div className="flex min-h-10 items-center rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-sm font-mono [overflow-wrap:anywhere]">
                {f.value}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Environment Variables */}
      <div className={`overflow-hidden ${panel}`}>
        <div className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-3">
          <div>
            <h3 className={sectionTitle}>Variables d’environnement</h3>
            <p className="text-xs text-[var(--color-text-muted)] mt-0.5">
              {envVars.length} variable{envVars.length > 1 ? "s" : ""}
              {" · "}
              {secrets} secret{secrets > 1 ? "s" : ""}
              {app.secretName && ` · les clés du secret ${app.secretName} s’y ajoutent, sans être affichées`}
            </p>
          </div>
        </div>

        {/* Header row */}
        <div className="flex items-center gap-2 border-b border-[var(--color-border)] bg-[var(--color-bg)] px-4 py-2">
          <span className="w-32 shrink-0 sm:w-64 text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--color-text-muted)]">Nom</span>
          <span className="flex-1 text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--color-text-muted)]">Valeur</span>
        </div>

        {envVars.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-sm text-[var(--color-text-muted)]">Aucune variable</p>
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
            <svg aria-hidden="true" className="w-3.5 h-3.5 text-amber-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <span className="text-xs text-[var(--color-text-muted)]">
              Un changement s’applique au prochain déploiement.
            </span>
          </div>
        )}
      </div>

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

function EnvVarRow({ envVar }: { envVar: EnvVar }) {
  const isSecret = Boolean(envVar.valueFrom);
  const displayValue = isSecret
    ? `secret : ${envVar.valueFrom!.secretKeyRef.name}/${envVar.valueFrom!.secretKeyRef.key}`
    : envVar.value ?? "";

  return (
    <div className="flex items-center gap-2 border-b border-[var(--color-border)] px-4 py-2.5 last:border-b-0">
      <span className="w-32 shrink-0 text-sm font-mono [overflow-wrap:anywhere] sm:w-64">{envVar.name}</span>
      <span className="min-w-0 flex-1 text-sm font-mono [overflow-wrap:anywhere] text-[var(--color-text-muted)]">
        {isSecret ? (
          <span className="inline-flex items-center gap-1.5">
            <svg aria-hidden="true" className="h-3 w-3 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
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
