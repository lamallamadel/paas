import { extractOperationSummary } from "./operation-result";

export type Operation = {
  operationId: string;
  type: string;
  status: string;
  actorName?: string | null;
  target?: Record<string, unknown>;
  result?: unknown;
  error?: string | null;
  createdAt?: string;
  startedAt?: string;
  finishedAt?: string;
};

export type OperationsPage = { operations: Operation[]; count: number; total: number };

const STALLED_AFTER_MS = 5 * 60_000;

const dateFormat = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

export function formatDate(value?: string): string {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? dateFormat.format(date) : "Date inconnue";
}

export function duration(from?: string, to?: string): string | null {
  const seconds = Math.round((Date.parse(to ?? "") - Date.parse(from ?? "")) / 1000);
  if (Number.isNaN(seconds) || seconds < 0) return null;
  if (seconds < 60) return `${seconds} s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min${seconds % 60 ? ` ${seconds % 60} s` : ""}`;
  return `${Math.floor(seconds / 3600)} h ${Math.floor((seconds % 3600) / 60)} min`;
}

/** Why an operation failed, or null when it did not. */
export function operationDetails(operation: Operation): string | null {
  if (operation.status !== "failed") return null;
  return extractOperationSummary(operation)?.error ?? "La plateforme n’a pas donné de cause.";
}

/** Page of the target. Apps have none here: the operation does not say in which project they are. */
export function operationHref({ type, status, target }: Operation): string | null {
  if (type === "platform.restart") return "/infrastructure";
  const name = target?.name;
  if (typeof name !== "string" || !name || !type.startsWith("project.")) return null;
  const gone = (type === "project.delete" && status === "succeeded") || (type === "project.create" && status !== "succeeded");
  return gone ? null : `/projects/${name}`;
}

/** Accepted long ago and never started: the worker is probably down. */
export function isStalled(operation: Operation, now: number): boolean {
  return operation.status === "accepted" && now - Date.parse(operation.createdAt ?? "") > STALLED_AFTER_MS;
}
