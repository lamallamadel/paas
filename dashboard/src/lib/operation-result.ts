export type OperationSummaryInfo = {
  operationId: string;
  operationType?: string;
  operationStatus?: string;
  operationSummary?: string;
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

  return {
    operationId,
    operationType,
    operationStatus,
    operationSummary,
  };
}
