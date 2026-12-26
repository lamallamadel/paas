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
    typeof data.error === "string"
      ? data.error
      : typeof data.operation === "object" &&
          data.operation !== null &&
          typeof (data.operation as Record<string, unknown>).error === "string"
        ? String((data.operation as Record<string, unknown>).error)
        : operationStatus === "failed"
          ? endOfOutput(data.result)
          : undefined;

  return {
    operationId,
    operationType,
    operationStatus,
    operationSummary,
    error,
  };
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
