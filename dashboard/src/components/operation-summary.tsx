"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  extractOperationSummary,
  isFailedOperation,
  isSucceededOperation,
  type OperationSummaryInfo,
} from "@/lib/operation-result";
import { StatusText, type StatusTone } from "./status-text";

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

    // Never reset: on a retry, the previous result is still current for one render.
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

  const view = useMemo((): { title: string; description: string; tone: StatusTone; activeStep: number } | null => {
    switch (phase) {
      case "request_sent":
        return { title: copy.requestSent, description: "Envoi à la plateforme.", tone: "progress", activeStep: 0 };
      case "accepted":
        return { title: copy.accepted, description: "Le travail est en file d’attente.", tone: "progress", activeStep: 1 };
      case "running":
        return { title: copy.running, description: "Cela peut prendre un moment.", tone: "progress", activeStep: 2 };
      case "succeeded":
        return { title: copy.succeeded, description: "", tone: "ok", activeStep: 3 };
      case "failed":
        return {
          title: copy.failed,
          description: current?.error || "La plateforme n’a pas pu terminer l’opération.",
          tone: "error",
          activeStep: 3,
        };
      case "transport_error":
        return {
          title: "La demande n’a pas abouti",
          description: error || "La plateforme n’a pas répondu.",
          tone: "error",
          activeStep: 0,
        };
      case "unknown":
        return {
          title: "État de l’opération inconnu",
          description: current?.operationSummary || "",
          tone: "unknown",
          activeStep: 1,
        };
      default:
        return null;
    }
  }, [phase, copy, current?.error, current?.operationSummary, error]);

  if (!view) return null;

  const steps = ["Envoyée", "Acceptée", "En cours", phase === "failed" ? "Échouée" : "Terminée"];
  const barColor =
    view.tone === "error"
      ? "bg-[var(--color-error)]"
      : view.tone === "ok"
        ? "bg-[var(--color-success)]"
        : "bg-[var(--color-primary)]";
  const named = target && view.description.startsWith(`${target} :`);
  const description = [!named && target, view.description].filter(Boolean).join(" · ");

  return (
    <div
      role={view.tone === "error" ? "alert" : "status"}
      className="rounded-[14px] border border-[var(--color-border)] bg-[var(--color-surface)] px-5 py-4"
    >
      <div className="font-semibold">
        <StatusText tone={view.tone}>{view.title}</StatusText>
      </div>
      {description && (
        <p className="mt-1 text-sm text-[var(--color-text-muted)] [overflow-wrap:anywhere]">{description}</p>
      )}

      <ol className="mt-4 grid grid-cols-4 gap-2">
        {steps.map((step, index) => (
          <li key={step} className="space-y-1.5">
            <div className={`h-1 rounded-full ${index <= view.activeStep ? barColor : "bg-[var(--color-border)]"}`} />
            <div
              className={`text-[13px] ${index <= view.activeStep ? "" : "text-[var(--color-text-muted)]"}`}
              aria-current={index === view.activeStep ? "step" : undefined}
            >
              {step}
            </div>
          </li>
        ))}
      </ol>

      {current?.operationId && (
        <details className="mt-4 text-[13px] text-[var(--color-text-muted)]">
          <summary className="cursor-pointer select-none">Détails techniques</summary>
          <div className="mt-2 space-y-1 font-mono [overflow-wrap:anywhere]">
            <div>opération : {current.operationId}</div>
            {current.operationType && <div>type : {current.operationType}</div>}
            {current.operationStatus && <div>état : {current.operationStatus}</div>}
          </div>
        </details>
      )}
    </div>
  );
}
