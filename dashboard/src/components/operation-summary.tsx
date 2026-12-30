"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  extractOperationSummary,
  isFailedOperation,
  isSucceededOperation,
  type OperationSummaryInfo,
} from "@/lib/operation-result";

type ActionKind =
  | "operation"
  | "delete-project"
  | "delete-app"
  | "delete-service"
  | "deploy"
  | "restart"
  | "refresh"
  | "rollback"
  | "create-project"
  | "add-service"
  | "attach-service"
  | "detach-service";

type OperationSummaryProps = {
  operation: OperationSummaryInfo | null;
  action?: ActionKind;
  target?: string;
  requesting?: boolean;
  error?: string | null;
  onSucceeded?: (operation: OperationSummaryInfo) => void;
  onFailed?: (operation: OperationSummaryInfo) => void;
};

const ACTION_COPY: Record<ActionKind, Record<"requestSent" | "accepted" | "running" | "succeeded" | "failed", string>> = {
  operation: {
    requestSent: "Demande envoyée",
    accepted: "Demande acceptée",
    running: "Opération en cours",
    succeeded: "Opération terminée",
    failed: "L’opération a échoué",
  },
  "delete-project": {
    requestSent: "Demande de suppression envoyée",
    accepted: "Suppression du projet acceptée",
    running: "Suppression du projet en cours",
    succeeded: "Projet supprimé",
    failed: "La suppression du projet a échoué",
  },
  "delete-app": {
    requestSent: "Demande de suppression envoyée",
    accepted: "Suppression de l’application acceptée",
    running: "Suppression de l’application en cours",
    succeeded: "Application supprimée",
    failed: "La suppression de l’application a échoué",
  },
  "delete-service": {
    requestSent: "Demande de suppression envoyée",
    accepted: "Suppression du service acceptée",
    running: "Suppression du service en cours",
    succeeded: "Service supprimé",
    failed: "La suppression du service a échoué",
  },
  deploy: {
    requestSent: "Demande de déploiement envoyée",
    accepted: "Déploiement accepté",
    running: "Déploiement en cours",
    succeeded: "Déploiement terminé",
    failed: "Le déploiement a échoué",
  },
  restart: {
    requestSent: "Demande de redémarrage envoyée",
    accepted: "Redémarrage accepté",
    running: "Redémarrage en cours",
    succeeded: "Redémarrage terminé",
    failed: "Le redémarrage a échoué",
  },
  refresh: {
    requestSent: "Demande d’actualisation envoyée",
    accepted: "Actualisation acceptée",
    running: "Actualisation en cours",
    succeeded: "Actualisation terminée",
    failed: "L’actualisation a échoué",
  },
  rollback: {
    requestSent: "Demande de retour envoyée",
    accepted: "Retour à une version accepté",
    running: "Retour à une version en cours",
    succeeded: "Version rétablie",
    failed: "Le retour à cette version a échoué",
  },
  "create-project": {
    requestSent: "Demande de création envoyée",
    accepted: "Création du projet acceptée",
    running: "Création du projet en cours",
    succeeded: "Projet créé",
    failed: "La création du projet a échoué",
  },
  "add-service": {
    requestSent: "Demande d’ajout envoyée",
    accepted: "Ajout du service accepté",
    running: "Ajout du service en cours",
    succeeded: "Service ajouté",
    failed: "L’ajout du service a échoué",
  },
  "attach-service": {
    requestSent: "Demande de rattachement envoyée",
    accepted: "Rattachement accepté",
    running: "Rattachement en cours",
    succeeded: "Service rattaché",
    failed: "Le rattachement a échoué",
  },
  "detach-service": {
    requestSent: "Demande de détachement envoyée",
    accepted: "Détachement accepté",
    running: "Détachement en cours",
    succeeded: "Service détaché",
    failed: "Le détachement a échoué",
  },
};

function phaseFor(
  operation: OperationSummaryInfo | null,
  requesting: boolean,
  error?: string | null
) {
  if (!operation && requesting) return "request_sent";
  if (!operation && error) return "transport_error";
  if (!operation) return null;

  if (isSucceededOperation(operation)) return "succeeded";
  if (isFailedOperation(operation)) return "failed";

  if (operation.operationStatus === "running") return "running";
  if (operation.operationStatus === "accepted") return "accepted";

  return "unknown";
}

export function OperationSummary({
  operation,
  action = "operation",
  target,
  requesting = false,
  error = null,
  onSucceeded,
  onFailed,
}: OperationSummaryProps) {
  const [current, setCurrent] = useState<OperationSummaryInfo | null>(operation);
  const notifiedRef = useRef<string | null>(null);

  useEffect(() => {
    setCurrent(operation);
  }, [operation]);

  useEffect(() => {
    if (!current?.operationId) return;

    const status = current.operationStatus || "unknown";
    if (!["accepted", "running"].includes(status)) return;

    let cancelled = false;

    const poll = async () => {
      try {
        const response = await fetch(`/api/operations/${current.operationId}`, { cache: "no-store" });
        if (!response.ok) return;
        const data = await response.json();
        const next = extractOperationSummary(data);
        if (!cancelled && next) {
          setCurrent(next);
        }
      } catch {
        // Keep the last visible operation state.
      }
    };

    poll();
    const timer = window.setInterval(poll, 2_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [current?.operationId, current?.operationStatus]);

  useEffect(() => {
    if (!current?.operationId) return;

    const key = `${current.operationId}:${current.operationStatus || "unknown"}`;
    if (notifiedRef.current === key) return;

    if (isSucceededOperation(current)) {
      notifiedRef.current = key;
      onSucceeded?.(current);
      return;
    }

    if (isFailedOperation(current)) {
      notifiedRef.current = key;
      onFailed?.(current);
    }
  }, [current, onSucceeded, onFailed]);

  const phase = phaseFor(current, requesting, error);
  const copy = ACTION_COPY[action];

  const view = useMemo(() => {
    if (phase === "request_sent") {
      return {
        title: copy.requestSent,
        description: "Envoi de la demande à la plateforme.",
        badge: "Envoi",
        shell: "border-sky-500/30 bg-sky-500/10",
        text: "text-sky-200",
        dot: "bg-sky-400 animate-pulse",
        activeStep: 0,
      };
    }

    if (phase === "accepted") {
      return {
        title: copy.accepted,
        description: "La demande attend son tour.",
        badge: "En file",
        shell: "border-sky-500/30 bg-sky-500/10",
        text: "text-sky-200",
        dot: "bg-sky-400 animate-pulse",
        activeStep: 1,
      };
    }

    if (phase === "running") {
      return {
        title: copy.running,
        description: "Cela peut prendre quelques minutes. Vous pouvez quitter cette page.",
        badge: "En cours",
        shell: "border-amber-500/30 bg-amber-500/10",
        text: "text-amber-200",
        dot: "bg-amber-400 animate-pulse",
        activeStep: 2,
      };
    }

    if (phase === "succeeded") {
      return {
        title: copy.succeeded,
        description: "Tout s’est bien passé.",
        badge: "Réussie",
        shell: "border-emerald-500/30 bg-emerald-500/10",
        text: "text-emerald-200",
        dot: "bg-emerald-400",
        activeStep: 3,
      };
    }

    if (phase === "failed") {
      return {
        title: copy.failed,
        description: current?.error || "La plateforme n’a pas donné de cause.",
        badge: "Échouée",
        shell: "border-red-500/30 bg-red-500/10",
        text: "text-red-200",
        dot: "bg-red-400",
        activeStep: 3,
      };
    }

    if (phase === "transport_error") {
      return {
        title: "La demande a échoué",
        description: error || "La plateforme n’a pas répondu.",
        badge: "Erreur",
        shell: "border-red-500/30 bg-red-500/10",
        text: "text-red-200",
        dot: "bg-red-400",
        activeStep: 0,
      };
    }

    if (phase === "unknown") {
      return {
        title: "État de l’opération inconnu",
        description: current?.operationSummary || "La plateforme a renvoyé un état que le dashboard ne connaît pas.",
        badge: "Inconnue",
        shell: "border-zinc-500/30 bg-zinc-500/10",
        text: "text-zinc-200",
        dot: "bg-zinc-400",
        activeStep: 1,
      };
    }

    return null;
  }, [phase, copy, current?.error, current?.operationSummary, error]);

  if (!view) return null;

  const steps = ["Envoyée", "En file", "En cours", phase === "failed" ? "Échouée" : "Terminée"];

  return (
    <div role={phase === "failed" || phase === "transport_error" ? "alert" : "status"} className={`rounded-xl border px-4 py-3 shadow-[var(--shadow-sm)] ${view.shell}`}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className={`h-2.5 w-2.5 rounded-full ${view.dot}`} />
            <div className={`text-sm font-semibold ${view.text}`}>{view.title}</div>
          </div>
          <p className="mt-1 text-xs text-[var(--color-text-muted)] [overflow-wrap:anywhere]">
            {target ? `${target} · ${view.description}` : view.description}
          </p>
        </div>
        <span className={`shrink-0 rounded-full border border-current/20 px-2 py-0.5 text-[11px] font-medium ${view.text}`}>
          {view.badge}
        </span>
      </div>

      <div className="mt-3 grid grid-cols-4 gap-2">
        {steps.map((step, index) => {
          const done = index <= view.activeStep;
          return (
            <div key={step} className="space-y-1">
              <div className={`h-1.5 rounded-full ${done ? "bg-current" : "bg-[var(--color-border)]"} ${view.text}`} />
              <div className="text-[10px] uppercase tracking-[0.12em] text-[var(--color-text-muted)]">
                {step}
              </div>
            </div>
          );
        })}
      </div>

      {current?.operationId && (
        <details className="mt-3 text-[11px] text-[var(--color-text-muted)]">
          <summary className="cursor-pointer select-none">Détails techniques</summary>
          <div className="mt-2 space-y-1 font-mono">
            <div>opération : {current.operationId}</div>
            {current.operationType && <div>type : {current.operationType}</div>}
            {current.operationStatus && <div>état : {current.operationStatus}</div>}
          </div>
        </details>
      )}
    </div>
  );
}
