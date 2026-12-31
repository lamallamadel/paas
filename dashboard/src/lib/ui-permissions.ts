import {
  normalizeRoles,
  type PlatformRole,
} from "./permissions";

export function normalizeSessionRoles(input: unknown): PlatformRole[] {
  return normalizeRoles(input);
}

export function primaryRoleLabel(roles: unknown): string {
  const normalized = normalizeSessionRoles(roles);
  return normalized[0] ?? "unauthenticated";
}
