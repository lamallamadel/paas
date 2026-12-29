"use client";

import { useState } from "react";
import { extractOperationSummary, isPendingOperation, type OperationSummaryInfo } from "./operation-result";

export type AppAction = "deploy" | "restart" | "refresh" | "rollback";

const FAILURES: Record<AppAction, string> = {
  deploy: "Le déploiement a échoué.",
  restart: "Le redémarrage a échoué.",
  refresh: "Le déploiement a échoué.",
  rollback: "Le retour à la version précédente a échoué.",
};

/** Starts an operation on an app. Spread `summary` on <OperationSummary> to follow it. */
export function useAppAction(app: string, onChanged: () => void) {
  const [action, setAction] = useState<AppAction>("deploy");
  const [requesting, setRequesting] = useState(false);
  const [operation, setOperation] = useState<OperationSummaryInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(next: AppAction, body?: { revision: number }) {
    setAction(next);
    setRequesting(true);
    setOperation(null);
    setError(null);
    try {
      const response = await fetch(`/api/apps/${app}/${next}`, {
        method: "POST",
        body: body && JSON.stringify(body),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      const accepted = extractOperationSummary(data);
      setOperation(accepted);
      if (data.output && !isPendingOperation(accepted)) sessionStorage.setItem(`deploy-output:${app}`, data.output);
      if (!isPendingOperation(accepted)) onChanged();
    } catch (err) {
      setError((err instanceof Error && err.message) || FAILURES[next]);
    } finally {
      setRequesting(false);
    }
  }

  return {
    run,
    requesting,
    summary: { operation, action, target: app, requesting, error, onSucceeded: onChanged },
  };
}
