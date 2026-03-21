import {
  canPerformAction,
  normalizeRoles,
  type PlatformRole,
} from "./permissions";

export type UiAction =
  | "deploy"
  | "restart"
  | "delete"
  | "diff"
  | "logs"
  | "events"
  | "doctor"
  | "validate"
  | "manifests";

export function normalizeSessionRoles(input: unknown): PlatformRole[] {
  return normalizeRoles(input);
}

export function canAccessUiAction(action: UiAction, roles: unknown): boolean {
  if (action === "diff") return canPerformAction("diff", roles);
  if (action === "logs") return canPerformAction("logs", roles);
  if (action === "events") return canPerformAction("events", roles);
  if (action === "doctor") return canPerformAction("doctor", roles);
  if (action === "validate") return canPerformAction("validate", roles);
  if (action === "manifests") return canPerformAction("manifests", roles);
  return canPerformAction(action, roles);
}

export function primaryRoleLabel(roles: unknown): string {
  const normalized = normalizeSessionRoles(roles);
  return normalized[0] ?? "unauthenticated";
}
