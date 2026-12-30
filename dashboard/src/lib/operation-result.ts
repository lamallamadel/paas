import { problemTexts } from "./service-connections";
import type { RequirementProblem } from "./types";

export type OperationSummaryInfo = {
  operationId: string;
  operationType?: string;
  operationStatus?: string;
  operationSummary?: string;
  error?: string;
};

export function extractOperationSummary(payload: unknown): OperationSummaryInfo | null {
  if (!payload || typeof payload !== "object") return null;

  const data = payload as Record<string, unknown>;
  const operationId = typeof data.operationId === "string" ? data.operationId : null;
  if (!operationId) return null;

  const operationType =
    typeof data.operationType === "string"
      ? data.operationType
      : typeof data.type === "string"
        ? data.type
        : typeof data.operation === "object" &&
            data.operation !== null &&
            typeof (data.operation as Record<string, unknown>).type === "string"
          ? String((data.operation as Record<string, unknown>).type)
          : undefined;

  const operationStatus =
    typeof data.operationStatus === "string"
      ? data.operationStatus
      : typeof data.status === "string"
        ? data.status
        : typeof data.operation === "object" &&
            data.operation !== null &&
            typeof (data.operation as Record<string, unknown>).status === "string"
          ? String((data.operation as Record<string, unknown>).status)
          : undefined;

  const operationSummary =
    typeof data.operationSummary === "string"
      ? data.operationSummary
      : `Operation ${operationId}${operationType ? ` · ${operationType}` : ""}${operationStatus ? ` · ${operationStatus}` : ""}`;

  const error =
    refusal(data.result) ??
    rolloutFailure(data.result) ??
    (typeof data.error === "string"
      ? data.error
      : typeof data.operation === "object" &&
          data.operation !== null &&
          typeof (data.operation as Record<string, unknown>).error === "string"
        ? String((data.operation as Record<string, unknown>).error)
        : operationStatus === "failed"
          ? endOfOutput(data.result)
          : undefined);

  return {
    operationId,
    operationType,
    operationStatus,
    operationSummary,
    error,
  };
}

/** The deployment did not start: an app lacks a service that it declares. */
function refusal(result: unknown): string | undefined {
  const problems = (result as { requirements?: RequirementProblem[] } | null | undefined)?.requirements;
  return problems?.length ? `Déploiement refusé : ${problemTexts(problems).join(" ")}` : undefined;
}

const ROLLOUT_FAILURES: Record<string, string> = {
  image: "l’image est introuvable ou son accès est refusé",
  config: "le conteneur ne peut pas être créé",
  crash: "l’application s’arrête après son démarrage",
  probe: "l’application tourne, mais ne répond pas sur son chemin de contrôle",
  refused: "le cluster refuse les pods",
  capacity: "aucun serveur n’a la place d’accueillir les pods",
  timeout: "les pods ne sont pas prêts à temps",
  cluster: "le cluster ne répond pas",
};

/** The control plane tells why the pods of a deployment did not start. */
function rolloutFailure(result: unknown): string | undefined {
  const failure = (result as { failure?: Record<string, unknown> } | null | undefined)?.failure;
  const text = failure && ROLLOUT_FAILURES[String(failure.reason)];
  if (!text) return undefined;

  const outOfMemory = failure.detail === "OOMKilled";
  const facts = [typeof failure.exitCode === "number" && `code ${failure.exitCode}`, outOfMemory && "mémoire insuffisante"]
    .filter(Boolean)
    .join(", ");
  return [
    `${failure.workload} : ${text}${facts && ` (${facts})`}.`,
    !outOfMemory && failure.detail,
    failure.reason === "crash" && "Ses logs en disent plus.",
  ]
    .filter(Boolean)
    .join(" ");
}

/** Tools explain a failure in the last lines of their output. */
function endOfOutput(result: unknown): string | undefined {
  const output = result && typeof result === "object" ? (result as Record<string, unknown>).output : undefined;
  return typeof output === "string" ? output.trim().split("\n").slice(-3).join("\n") || undefined : undefined;
}

export function isPendingOperation(operation: OperationSummaryInfo | null | undefined): boolean {
  return (
    operation?.operationStatus === "accepted" ||
    operation?.operationStatus === "running"
  );
}

export function isSucceededOperation(operation: OperationSummaryInfo | null | undefined): boolean {
  return operation?.operationStatus === "succeeded";
}

export function isFailedOperation(operation: OperationSummaryInfo | null | undefined): boolean {
  return operation?.operationStatus === "failed";
}
