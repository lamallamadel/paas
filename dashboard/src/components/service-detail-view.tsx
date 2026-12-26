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
import {
  dangerButton,
  Details,
  field,
  Issues,
  PodList,
  primaryButton,
  row,
  secondaryButton,
  Section,
  SERVICE_MODES,
  SERVICES,
} from "./detail";
import { Dialog } from "./dialog";
import { OperationSummary } from "./operation-summary";
import { HealthText } from "./status-text";
import { ErrorPanel, LoadingPanel } from "./ui-state";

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
  const connection = info.connection;
  const code = (value?: string | null) => value && <code className="text-[13px]">{value}</code>;

  return (
    <div className="space-y-8">
      <div>
        <Link
          href={`/projects/${projectName}/services`}
          className="text-sm text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:underline"
        >
          Services
        </Link>
        <h1 className="mt-1 text-[28px] font-semibold leading-tight">{label}</h1>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-[var(--color-text-muted)]">
          {state && (
            <span className="text-[var(--color-text)]">
              <HealthText state={state} />
            </span>
          )}
          <span>
            {info.mode === "shared" ? "Partagé avec les autres projets de la plateforme" : "Dédié à ce projet"}
          </span>
        </div>
      </div>

      <Issues items={info.warnings ?? []} />

      <OperationSummary
        operation={operation}
        action={action}
        target={label}
        requesting={requesting}
        error={error}
        onSucceeded={() => done(action)}
      />

      <div className="grid gap-10 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-10">
          <div>
            <Section
              title="Applications rattachées"
              action={
                canManage &&
                free.length > 0 && (
                  <button
                    type="button"
                    onClick={() => openDialog("attach", free[0])}
                    disabled={requesting}
                    className="min-h-6 cursor-pointer text-sm text-[var(--color-primary)] hover:underline disabled:opacity-60"
                  >
                    Rattacher<span className="sr-only"> une application</span>
                  </button>
                )
              }
              empty={attached.length === 0 && "Aucune application n’utilise ce service."}
            >
              {attached.map((app) => (
                <li key={app} className={row}>
                  <Link
                    href={`/projects/${projectName}/apps/${app}`}
                    className="min-w-0 truncate text-[15px] font-medium hover:underline"
                  >
                    {app}
                  </Link>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => openDialog("detach", app)}
                      disabled={requesting}
                      className="min-h-6 cursor-pointer text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:underline disabled:opacity-60"
                    >
                      Détacher
                      <span className="sr-only"> {app}</span>
                    </button>
                  )}
                </li>
              ))}
            </Section>
            <p className="mt-3 text-sm text-[var(--color-text-muted)]">
              Un changement s’applique au prochain déploiement du projet.
            </p>
          </div>

          <PodList pods={project ? servicePods(project, serviceType) : []} />

          <Details
            title="Connexion"
            rows={[
              ["Hôte", code(connection.host)],
              ["Port", connection.port || null],
              ["Base de données", code(connection.database)],
              ["Bucket", code(connection.bucket)],
              ["Point d’accès", code(connection.endpoint)],
              ["Secret Kubernetes", code(connection.secretName)],
            ]}
          />

          {(info.connectionVars ?? []).length > 0 && (
            <Section title="Variables fournies aux applications">
              {info.connectionVars.map((name) => (
                <li key={name} className="px-5 py-3 font-mono text-[13px] [overflow-wrap:anywhere]">
                  {name}
                </li>
              ))}
            </Section>
          )}

          {serviceType === "keycloak" && <KeycloakThemePreview projectName={projectName} apps={info.allApps ?? []} />}
        </div>

        <div className="grid min-w-0 content-start gap-10 md:grid-cols-2 xl:grid-cols-1">
          <Details
            title="Informations"
            rows={[
              ["Mode", SERVICE_MODES[info.mode] ?? info.mode],
              ["Image", code(info.image)],
              ["Stockage", info.storage],
              ["CPU réservé", info.resources?.requests?.cpu],
              ["Mémoire réservée", info.resources?.requests?.memory],
              ["Limite CPU", info.resources?.limits?.cpu],
              ["Limite mémoire", info.resources?.limits?.memory],
            ]}
          />
          {canManage && (
            <section aria-label="Supprimer le service">
              <h2 className="pb-2 text-base font-semibold">Supprimer le service</h2>
              <p className="pb-4 text-sm text-[var(--color-text-muted)]">
                {attached.length > 0
                  ? "Détachez d’abord toutes les applications."
                  : "Le service est retiré du contrat du projet."}
              </p>
              <button
                type="button"
                onClick={() => openDialog("delete")}
                disabled={attached.length > 0 || requesting}
                className={dangerButton}
              >
                Supprimer {label}
              </button>
            </section>
          )}
        </div>
      </div>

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
