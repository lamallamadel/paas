"use client";

import { useState } from "react";
import { extractOperationSummary, isPendingOperation, type OperationSummaryInfo } from "@/lib/operation-result";
import { useAccess } from "@/lib/use-access";
import {
  PLATFORM_MODULES,
  countPlatform,
  describeBackup,
  restartableDeployments,
  summarizePlatform,
  type PlatformBackup,
  type PlatformModule,
  type PlatformPod,
  type PlatformRoute,
} from "@/lib/platform";
import { readableWarning } from "@/lib/project-health";
import { apiPost } from "@/lib/ui-api";
import { usePlatform } from "@/lib/use-platform";
import { dangerButton, secondaryButton } from "./detail";
import { Dialog } from "./dialog";
import { Figures } from "./figures";
import { PlatformStatusText } from "./health-strip";
import { OperationSummary } from "./operation-summary";
import { panel } from "./project-list";
import { StatusText } from "./status-text";

type Deployment = { name: string; namespace: string };

const line = "flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-3 text-sm";
const muted = "text-[var(--color-text-muted)]";

const CONSEQUENCES: Record<string, string> = {
  postgres:
    "La base de la plateforme s’arrête avant de redémarrer. Le dashboard et la connexion sont indisponibles pendant ce temps.",
  redis: "Le cache de la plateforme s’arrête avant de redémarrer.",
  auth: "Personne ne peut se connecter au dashboard ni aux applications protégées tant que Keycloak n’a pas redémarré.",
};

export function InfrastructureView() {
  const { access, can } = useAccess();
  const { modules, reload } = usePlatform();
  const [asked, setAsked] = useState<Deployment | null>(null);
  const [target, setTarget] = useState("");
  const [requesting, setRequesting] = useState(false);
  const [operation, setOperation] = useState<OperationSummaryInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  const statuses = PLATFORM_MODULES.map(({ name }) => modules[name]?.status);
  const known = statuses.filter((status) => status !== undefined);
  const title = known.length < statuses.length ? "Vérification de la plateforme…" : summarizePlatform(known).title;
  const counts = known.length < statuses.length ? null : countPlatform(known);
  const mayRestart = can("platform:restart");
  const busy = requesting || isPendingOperation(operation);

  async function restart({ name, namespace }: Deployment) {
    setAsked(null);
    setTarget(name);
    setRequesting(true);
    setOperation(null);
    setError(null);
    try {
      const answer = await apiPost<{ error?: string }>("/api/platform/actions/restart", { name, namespace });
      const accepted = extractOperationSummary(answer);
      if (!accepted) throw new Error(answer.error);
      setOperation(accepted);
    } catch (err) {
      setError((err instanceof Error && err.message) || "Le redémarrage n’a pas pu être demandé.");
    } finally {
      setRequesting(false);
    }
  }

  function finished(result: OperationSummaryInfo) {
    setOperation(result);
    reload();
  }

  if (access && !can("platform:read")) {
    return <p className={`px-5 py-4 text-sm ${panel}`}>Votre rôle ne permet pas de voir l’infrastructure.</p>;
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-[28px] font-semibold leading-tight">Infrastructure</h1>
        <p className={`mt-1.5 text-sm ${muted}`} aria-live="polite">
          {title}
        </p>
      </div>

      <Figures
        label="Composants par état"
        items={[
          { label: "En ligne", value: counts && counts.ok, tone: "ok" },
          { label: "Dégradés", value: counts && counts.warn, tone: "attention" },
          { label: "Indisponibles", value: counts && counts.error, tone: "error" },
          { label: "Inconnus", value: counts && counts.unknown, tone: "unknown" },
        ]}
      />

      <div className="empty:hidden">
        <OperationSummary
          operation={operation}
          action="restart"
          target={target}
          requesting={requesting}
          error={error}
          onSucceeded={finished}
          onFailed={finished}
        />
      </div>

      <div className="gap-x-6 xl:columns-2">
        {PLATFORM_MODULES.map(({ name, label, description }) => (
          <section key={name} aria-label={label} className="mb-10 break-inside-avoid">
            <div className="flex items-start justify-between gap-4 pb-3">
              <div>
                <h2 className="text-base font-semibold">{label}</h2>
                <p className={`mt-0.5 text-sm ${muted}`}>{description}</p>
              </div>
              <PlatformStatusText name={name} status={modules[name]?.status} />
            </div>
            <ModulePanel module={modules[name]} busy={busy} onRestart={mayRestart ? setAsked : undefined} />
          </section>
        ))}
      </div>

      <Dialog open={asked !== null} title={`Redémarrer ${asked?.name} ?`} onClose={() => setAsked(null)}>
        <p className={`mt-3 text-sm ${muted}`}>
          {CONSEQUENCES[asked?.name ?? ""] ?? "Ce composant ne répond pas pendant son redémarrage."}
        </p>
        <div className="mt-6 flex justify-end gap-3">
          <button type="button" onClick={() => setAsked(null)} className={secondaryButton}>
            Annuler
          </button>
          <button type="button" onClick={() => asked && restart(asked)} className={dangerButton}>
            Redémarrer
          </button>
        </div>
      </Dialog>
    </div>
  );
}

function ModulePanel({
  module,
  busy,
  onRestart,
}: {
  module?: PlatformModule;
  busy: boolean;
  onRestart?: (deployment: Deployment) => void;
}) {
  if (!module) return <p className={`px-5 py-4 text-sm ${muted} ${panel}`}>Vérification…</p>;

  const { pods = [], pvc = [], routes = [], warnings = [] } = module;
  const deployments = onRestart ? restartableDeployments(pods) : [];
  const problems = [...new Set(warnings.map((warning) => readableWarning(warning.replace(/^\w+: /, ""))))];

  return (
    <div className={`divide-y divide-[var(--color-border)] ${panel}`}>
      {problems.map((problem) => (
        <p key={problem} className="px-5 py-3 text-sm [overflow-wrap:anywhere]">
          {problem}
        </p>
      ))}
      {pods.length === 0 && module.status === "error" && (
        <p className="px-5 py-3 text-sm">Aucun pod ne tourne pour ce composant.</p>
      )}
      {pods.map((pod) => (
        <PodLine key={`${pod.namespace}/${pod.name}`} pod={pod} />
      ))}
      {pvc.map((volume) => (
        <div key={volume.name} className={line}>
          <span className="min-w-0 [overflow-wrap:anywhere]">
            Volume <span className="font-mono text-[13px]">{volume.name}</span>
          </span>
          <span className="flex items-center gap-4">
            {volume.storage && <span className={muted}>{volume.storage}</span>}
            <StatusText tone={volume.status === "Bound" ? "ok" : "error"}>
              {volume.status === "Bound" ? "Attaché" : volume.status}
            </StatusText>
          </span>
        </div>
      ))}
      {module.backups && <Backups backups={module.backups} />}
      {routes.length > 0 && <Routes routes={routes} />}
      {onRestart && deployments.length > 0 && (
        <div className="flex flex-wrap justify-end gap-3 px-5 py-3">
          {deployments.map((deployment) => (
            <button
              key={deployment.name}
              type="button"
              disabled={busy}
              onClick={() => onRestart(deployment)}
              className={secondaryButton}
            >
              Redémarrer {deployment.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function PodLine({ pod }: { pod: PlatformPod }) {
  const ready = pod.phase === "Running" && pod.totalContainers > 0 && pod.readyContainers >= pod.totalContainers;
  return (
    <div className={line}>
      <span className="min-w-0">
        <span className="block font-mono text-[13px] [overflow-wrap:anywhere]">{pod.name}</span>
        {pod.node && <span className={`block text-[13px] ${muted}`}>sur {pod.node}</span>}
      </span>
      <span className="flex items-center gap-4">
        {pod.restartCount > 0 && (
          <span className={`whitespace-nowrap ${muted}`}>
            {pod.restartCount} redémarrage{pod.restartCount > 1 ? "s" : ""}
          </span>
        )}
        <StatusText tone={ready ? "ok" : pod.waitingReason || pod.phase === "Failed" ? "error" : "attention"}>
          {ready ? "Prêt" : pod.waitingReason || (pod.phase === "Running" ? "Pas encore prêt" : pod.phase)}
        </StatusText>
      </span>
    </div>
  );
}

function Backups({ backups }: { backups: PlatformBackup[] }) {
  if (backups.length === 0) return <p className="px-5 py-3 text-sm">Aucune sauvegarde n’est prévue.</p>;
  return backups.map((backup) => {
    const { database, tone, label } = describeBackup(backup);
    return (
      <div key={`${backup.namespace}/${backup.name}`} className={line}>
        <span className="min-w-0 [overflow-wrap:anywhere]">
          {database}
        </span>
        <StatusText tone={tone}>{label}</StatusText>
      </div>
    );
  });
}

function Routes({ routes }: { routes: PlatformRoute[] }) {
  return (
    <details className="text-sm">
      <summary className="cursor-pointer select-none px-5 py-3 font-medium">
        {routes.length === 1 ? "1 adresse exposée" : `${routes.length} adresses exposées`}
      </summary>
      <ul className="divide-y divide-[var(--color-border)] border-t border-[var(--color-border)]">
        {routes.map((route) => (
          <li key={`${route.namespace}/${route.ingress}/${route.host}${route.path}`} className={line}>
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {route.host ?? "Toutes les adresses"}
              {route.path !== "/" && route.path}
            </span>
            <span className={`min-w-0 [overflow-wrap:anywhere] ${muted}`}>
              {route.service ?? "service inconnu"} · {route.namespace}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}
