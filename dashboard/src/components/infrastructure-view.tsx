"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import { extractOperationSummary, isPendingOperation, type OperationSummaryInfo } from "@/lib/operation-result";
import { canPerformAction } from "@/lib/permissions";
import { PLATFORM_MODULES } from "@/lib/platform";
import { apiPost } from "@/lib/ui-api";
import { usePlatform } from "@/lib/use-platform";
import { dangerButton, secondaryButton } from "./detail";
import { Dialog } from "./dialog";
import { GlobalHealth } from "./global-health";
import { PlatformModuleCard } from "./modules/platform-module";
import { OperationSummary } from "./operation-summary";
import type { Deployment } from "./operator-insights";

const GROUPS = [
  { title: "Socle", names: ["database", "cache", "auth", "messaging"] },
  { title: "Trafic et observabilité", names: ["edge", "observability"] },
];

const CONSEQUENCES: Record<string, string> = {
  postgres:
    "La base de la plateforme s’arrête avant de redémarrer. Le dashboard et la connexion sont indisponibles pendant ce temps.",
  redis: "Le cache de la plateforme s’arrête avant de redémarrer.",
  auth: "Personne ne peut se connecter au dashboard ni aux applications protégées tant que Keycloak n’a pas redémarré.",
};

export function InfrastructureView() {
  const { data: session } = useSession();
  const { modules, reload } = usePlatform();
  const [asked, setAsked] = useState<Deployment | null>(null);
  const [target, setTarget] = useState("");
  const [requesting, setRequesting] = useState(false);
  const [operation, setOperation] = useState<OperationSummaryInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  const mayRestart = canPerformAction("platform:restart", session?.roles);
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

  const onRestart = mayRestart ? setAsked : undefined;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold">Infrastructure</h1>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">Santé de la plateforme et de ses composants</p>
      </div>

      <OperationSummary
        operation={operation}
        action="restart"
        target={target}
        requesting={requesting}
        error={error}
        onSucceeded={finished}
        onFailed={finished}
      />

      <GlobalHealth modules={modules} busy={busy} onRestart={onRestart} />

      {GROUPS.map(({ title, names }) => (
        <section key={title}>
          <h2 className="mb-4 text-xl font-semibold">{title}</h2>
          <div className="grid items-start gap-4 lg:grid-cols-2">
            {PLATFORM_MODULES.filter(({ name }) => names.includes(name)).map(({ name, label, description }) => (
              <PlatformModuleCard
                key={name}
                label={label}
                description={description}
                module={modules[name]}
                busy={busy}
                onRestart={onRestart}
              />
            ))}
          </div>
        </section>
      ))}

      <Dialog open={asked !== null} title={`Redémarrer ${asked?.name} ?`} onClose={() => setAsked(null)}>
        <p className="mt-3 text-sm text-[var(--color-text-muted)]">
          {CONSEQUENCES[asked?.name ?? ""] ?? "Ce composant ne répond pas pendant son redémarrage."}
        </p>
        <div className="mt-6 flex justify-end gap-2">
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
