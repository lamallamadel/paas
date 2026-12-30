"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { KeycloakThemePreview } from "@/components/keycloak-theme-preview";
import { extractOperationSummary, isPendingOperation, type OperationSummaryInfo } from "@/lib/operation-result";
import { canPerformAction } from "@/lib/permissions";
import { servicePods, serviceState } from "@/lib/project-health";
import type { ProjectInfo, ServiceInfoPayload } from "@/lib/types";
import { usePolled } from "@/lib/use-polled";
import { dangerButton, field, panel, primaryButton, secondaryButton, SERVICE_MODES, SERVICES, Warnings } from "./detail";
import { Dialog } from "./dialog";
import { OperationSummary } from "./operation-summary";
import { StatusBadge } from "./status-badge";
import { ErrorPanel, LoadingPanel } from "./ui-state";

const MODE_STYLES: Record<string, string> = {
  dedicated: "bg-violet-500/10 text-violet-300 border-violet-500/20",
  shared: "bg-sky-500/10 text-sky-300 border-sky-500/20",
};

type Action = "attach-service" | "detach-service" | "delete-service";

export function ServiceDetailView({ projectName, serviceType }: { projectName: string; serviceType: string }) {
  const router = useRouter();
  const { data: session } = useSession();
  const url = `/api/projects/${projectName}/services/${serviceType}`;
  const { data: info, error: loadError, reload } = usePolled<ServiceInfoPayload>(
    url,
    "Le service n’a pas pu être chargé.",
    15_000
  );
  // The service payload has no live state for a dedicated service: read it from the project.
  const { data: project } = usePolled<ProjectInfo>(`/api/projects/${projectName}`, "", 15_000);

  const [dialog, setDialog] = useState<"attach" | "detach" | "delete" | null>(null);
  const [appName, setAppName] = useState("");
  const [alias, setAlias] = useState("");
  const [confirmation, setConfirmation] = useState("");

  const [action, setAction] = useState<Action>("attach-service");
  const [requesting, setRequesting] = useState(false);
  const [operation, setOperation] = useState<OperationSummaryInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  function openDialog(next: "attach" | "detach" | "delete", app = "") {
    setAppName(app);
    setAlias("");
    setConfirmation("");
    setDialog(next);
  }

  function done(finished: Action) {
    if (finished === "delete-service") router.push(`/projects/${projectName}/services`);
    else reload();
  }

  async function run(next: Action, target: string, method: "POST" | "DELETE", body?: object) {
    // Close the dialog first: the progress is shown on the page behind it.
    setDialog(null);
    setAction(next);
    setRequesting(true);
    setOperation(null);
    setError(null);
    try {
      const response = await fetch(target, {
        method,
        headers: { "Content-Type": "application/json" },
        body: body && JSON.stringify(body),
      });
      const data = await response.json();
      if (!data.success) throw new Error(data.error);
      const accepted = extractOperationSummary(data);
      setOperation(accepted);
      if (!isPendingOperation(accepted)) done(next);
    } catch (err) {
      setError((err instanceof Error && err.message) || "La plateforme n’a pas pu traiter la demande.");
    } finally {
      setRequesting(false);
    }
  }

  if (!info) return loadError ? <ErrorPanel message={loadError} onRetry={reload} /> : <LoadingPanel />;

  const label = SERVICES[serviceType]?.label ?? info.label;
  const attached = info.attachedApps ?? [];
  const free = (info.allApps ?? []).filter((app) => !attached.includes(app));
  const canManage = canPerformAction("service:remove", session?.roles);
  const state = project && serviceState(project, serviceType);
  const pods = project ? servicePods(project, serviceType) : [];

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[var(--color-accent)]/10 text-lg font-bold text-[var(--color-accent)]">
          {SERVICES[serviceType]?.icon ?? info.icon}
        </span>
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-semibold">{label}</h2>
            <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${MODE_STYLES[info.mode]}`}>
              {SERVICE_MODES[info.mode] ?? info.mode}
            </span>
            {state && <StatusBadge status={state} />}
          </div>
          <p className="mt-0.5 text-sm text-[var(--color-text-muted)]">
            {info.mode === "shared" ? "Hébergé en dehors du projet" : `Réservé à ce projet, dans ${info.namespace}`}
          </p>
        </div>
      </div>

      <Warnings items={info.warnings ?? []} />

      <OperationSummary
        operation={operation}
        action={action}
        target={label}
        requesting={requesting}
        error={error}
        onSucceeded={() => done(action)}
      />

      {serviceType === "keycloak" && <KeycloakThemePreview projectName={projectName} apps={info.allApps ?? []} />}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Connexion */}
        <div className={`min-w-0 ${panel}`}>
          <div className="border-b border-[var(--color-border)] px-4 py-3">
            <h3 className="text-sm font-medium">Connexion</h3>
          </div>
          <div className="p-4 space-y-2">
            {info.connection.host && (
              <InfoRow label="Hôte" value={info.connection.host} mono />
            )}
            {info.connection.port && (
              <InfoRow label="Port" value={String(info.connection.port)} mono />
            )}
            {info.connection.database && (
              <InfoRow label="Base de données" value={info.connection.database} mono />
            )}
            {info.connection.internalUrl && (
              <InfoRow label="URL interne" value={info.connection.internalUrl} mono />
            )}
            {info.connection.clusterIP && (
              <InfoRow label="Adresse interne" value={info.connection.clusterIP} mono />
            )}
            {info.connection.secretName && (
              <InfoRow label="Secret Kubernetes" value={info.connection.secretName} mono />
            )}
            {info.connection.endpoint && (
              <InfoRow label="Point d’accès" value={info.connection.endpoint} mono />
            )}
            {info.connection.bucket && (
              <InfoRow label="Bucket" value={info.connection.bucket} mono />
            )}
          </div>
        </div>

        {/* Configuration */}
        <div className={`min-w-0 ${panel}`}>
          <div className="border-b border-[var(--color-border)] px-4 py-3">
            <h3 className="text-sm font-medium">Configuration</h3>
          </div>
          <div className="p-4 space-y-2">
            {info.image && <InfoRow label="Image" value={info.image} mono />}
            {info.storage && <InfoRow label="Stockage" value={info.storage} />}
            {info.resources?.requests?.cpu && (
              <InfoRow label="CPU réservé" value={info.resources.requests.cpu} />
            )}
            {info.resources?.requests?.memory && (
              <InfoRow label="Mémoire réservée" value={info.resources.requests.memory} />
            )}
            {info.resources?.limits?.cpu && (
              <InfoRow label="CPU maximum" value={info.resources.limits.cpu} />
            )}
            {info.resources?.limits?.memory && (
              <InfoRow label="Mémoire maximum" value={info.resources.limits.memory} />
            )}
          </div>
        </div>

        {/* Connection Variables */}
        <div className={`min-w-0 ${panel}`}>
          <div className="border-b border-[var(--color-border)] px-4 py-3">
            <h3 className="text-sm font-medium">Variables d’environnement</h3>
            <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
              Fournies aux applications rattachées
            </p>
          </div>
          <div className="p-4">
            <div className="space-y-1">
              {(info.connectionVars ?? []).map((v) => (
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
        <div className={`min-w-0 ${panel}`}>
          <div className="flex items-center justify-between gap-3 border-b border-[var(--color-border)] px-4 py-3">
            <h3 className="text-sm font-medium">Applications rattachées ({attached.length})</h3>
            {canManage && free.length > 0 && (
              <button
                type="button"
                onClick={() => openDialog("attach", free[0])}
                disabled={requesting}
                className="cursor-pointer rounded-md bg-[var(--color-accent)] px-2.5 py-1 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
              >
                + Rattacher
              </button>
            )}
          </div>
          <div className="space-y-2 p-4">
            {attached.length === 0 && (
              <p className="text-sm text-[var(--color-text-muted)]">Aucune application n’utilise ce service.</p>
            )}
            {attached.map((app) => (
              <div key={app} className="flex items-center justify-between gap-3 rounded-md bg-[var(--color-bg)] px-3 py-2">
                <Link href={`/projects/${projectName}/apps/${app}`} className="min-w-0 truncate text-sm font-medium hover:underline">
                  {app}
                </Link>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => openDialog("detach", app)}
                    disabled={requesting}
                    className="cursor-pointer text-xs text-red-400 hover:text-red-300 disabled:opacity-50"
                  >
                    Détacher<span className="sr-only"> {app}</span>
                  </button>
                )}
              </div>
            ))}
            <p className="pt-1 text-xs text-[var(--color-text-muted)]">
              Un changement s’applique au prochain déploiement du projet.
            </p>
          </div>
        </div>
      </div>

      {/* Pods (dedicated mode only) */}
      {pods.length > 0 && (
        <div className={`min-w-0 ${panel}`}>
          <div className="border-b border-[var(--color-border)] px-4 py-3">
            <h3 className="text-sm font-medium">Pods</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--color-border)] text-xs text-[var(--color-text-muted)]">
                  <th className="px-4 py-2 font-medium">Nom</th>
                  <th className="px-4 py-2 font-medium">État</th>
                  <th className="px-4 py-2 font-medium">Prêt</th>
                  <th className="px-4 py-2 font-medium">Redémarrages</th>
                </tr>
              </thead>
              <tbody>
                {pods.map((pod) => (
                  <tr key={pod.name} className="border-b border-[var(--color-border)] last:border-none">
                    <td className="px-4 py-2 font-mono text-xs">{pod.name}</td>
                    <td className="px-4 py-2">{pod.waitingReason ?? pod.phase}</td>
                    <td className="px-4 py-2">
                      {pod.readyContainers}/{pod.totalContainers}
                    </td>
                    <td className="px-4 py-2">{pod.restartCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {canManage && (
        <div className="overflow-hidden rounded-xl border border-red-500/30 bg-[var(--color-surface)] shadow-[var(--shadow-sm)]">
          <div className="border-b border-red-500/30 px-4 py-3">
            <h3 className="text-sm font-medium text-red-400">Zone de danger</h3>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-4 p-4">
            <div className="min-w-0 flex-1 basis-72">
              <p className="text-sm font-medium">Supprimer le service</p>
              <p className={`mt-0.5 text-xs ${attached.length > 0 ? "text-amber-300" : "text-[var(--color-text-muted)]"}`}>
                {attached.length > 0
                  ? "Détachez d’abord toutes les applications."
                  : "Le service est retiré du contrat du projet."}
              </p>
            </div>
            <button
              type="button"
              onClick={() => openDialog("delete")}
              disabled={attached.length > 0 || requesting}
              className={dangerButton}
            >
              Supprimer {label}
            </button>
          </div>
        </div>
      )}

      <Dialog open={dialog === "attach"} title={`Rattacher ${label}`} onClose={() => setDialog(null)}>
        <form
          className="mt-5 space-y-5"
          onSubmit={(event) => {
            event.preventDefault();
            run("attach-service", `${url}/attach`, "POST", { appName, alias: alias.trim() || undefined });
          }}
        >
          <div>
            <label htmlFor="attach-app" className="mb-2 block text-sm font-medium">
              Application
            </label>
            <select id="attach-app" value={appName} onChange={(event) => setAppName(event.target.value)} className={field}>
              {free.map((app) => (
                <option key={app}>{app}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="attach-alias" className="mb-2 block text-sm font-medium">
              Alias (facultatif)
            </label>
            <input
              id="attach-alias"
              value={alias}
              onChange={(event) => setAlias(event.target.value)}
              aria-describedby="attach-alias-help"
              className={field}
            />
            <p id="attach-alias-help" className="mt-2 text-sm text-[var(--color-text-muted)]">
              Préfixe des variables d’environnement, par exemple REPORTING_DB.
            </p>
          </div>
          <DialogActions onCancel={() => setDialog(null)}>
            <button type="submit" className={primaryButton}>
              Rattacher
            </button>
          </DialogActions>
        </form>
      </Dialog>

      <Dialog open={dialog === "detach"} title={`Détacher ${appName}`} onClose={() => setDialog(null)}>
        <p className="mb-6 mt-3 text-sm text-[var(--color-text-muted)]">
          Au prochain déploiement, {appName} ne recevra plus les variables de connexion à {label}.
        </p>
        <DialogActions onCancel={() => setDialog(null)}>
          <button
            type="button"
            onClick={() => run("detach-service", `${url}/detach`, "POST", { appName })}
            className={primaryButton}
          >
            Détacher
          </button>
        </DialogActions>
      </Dialog>

      <Dialog open={dialog === "delete"} title={`Supprimer ${label}`} onClose={() => setDialog(null)}>
        <form
          className="mt-3 space-y-5"
          onSubmit={(event) => {
            event.preventDefault();
            if (confirmation === serviceType) run("delete-service", url, "DELETE");
          }}
        >
          <p className="text-sm text-[var(--color-text-muted)]">
            {label} sera retiré du contrat de {projectName}.
            {info.mode === "dedicated" &&
              " L’instance déjà déployée et ses données restent dans le cluster : supprimez-les séparément."}
          </p>
          <div>
            <label htmlFor="delete-confirmation" className="mb-2 block text-sm font-medium">
              Saisissez « {serviceType} » pour confirmer
            </label>
            <input
              id="delete-confirmation"
              autoComplete="off"
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              className={field}
            />
          </div>
          <DialogActions onCancel={() => setDialog(null)}>
            <button type="submit" disabled={confirmation !== serviceType} className={dangerButton}>
              Supprimer
            </button>
          </DialogActions>
        </form>
      </Dialog>
    </div>
  );
}

function DialogActions({ onCancel, children }: { onCancel: () => void; children: React.ReactNode }) {
  return (
    <div className="flex justify-end gap-3">
      <button type="button" onClick={onCancel} className={secondaryButton}>
        Annuler
      </button>
      {children}
    </div>
  );
}

function InfoRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-xs text-[var(--color-text-muted)]">{label}</span>
      <span className={`text-sm ${mono ? "font-mono text-xs" : ""} min-w-0 text-right [overflow-wrap:anywhere]`}>
        {value}
      </span>
    </div>
  );
}
