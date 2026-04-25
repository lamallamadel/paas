export type PlatformRole =
  | "platform-admin"
  | "operator"
  | "auditor"
  | "viewer";

export type PlatformPermission =
  | "apps:read"
  | "apps:diagnose"
  | "apps:create"
  | "apps:deploy"
  | "apps:restart"
  | "apps:delete";

export const ROLE_PERMISSIONS: Record<PlatformRole, PlatformPermission[]> = {
  "platform-admin": [
    "apps:read",
    "apps:diagnose",
    "apps:create",
    "apps:deploy",
    "apps:restart",
    "apps:delete",
  ],
  operator: [
    "apps:read",
    "apps:diagnose",
    "apps:create",
    "apps:deploy",
    "apps:restart",
  ],
  auditor: [
    "apps:read",
    "apps:diagnose",
  ],
  viewer: [
    "apps:read",
  ],
};

export const ACTION_PERMISSIONS: Record<string, PlatformPermission> = {
  get: "apps:read",
  list: "apps:read",
  manifests: "apps:read",
  diff: "apps:diagnose",
  logs: "apps:diagnose",
  events: "apps:diagnose",
  doctor: "apps:diagnose",
  validate: "apps:diagnose",
  create: "apps:create",
  deploy: "apps:deploy",
  refresh: "apps:deploy",
  restart: "apps:restart",
  delete: "apps:delete",

  // Aliases used by project/service routes.
  update: "apps:deploy",
  destroy: "apps:delete",
};

export function normalizeRoles(input: unknown): PlatformRole[] {
  if (!Array.isArray(input)) {
    return [];
  }

  const allowed = new Set<PlatformRole>([
    "platform-admin",
    "operator",
    "auditor",
    "viewer",
  ]);

  return Array.from(
    new Set(
      input.filter(
        (value): value is PlatformRole =>
          typeof value === "string" && allowed.has(value as PlatformRole)
      )
    )
  );
}

export function getPermissionsForRoles(
  roles: PlatformRole[]
): PlatformPermission[] {
  return Array.from(new Set(roles.flatMap((role) => ROLE_PERMISSIONS[role] ?? [])));
}

export function getRequiredPermission(
  action: string
): PlatformPermission | null {
  return ACTION_PERMISSIONS[action] ?? null;
}

export function canPerformAction(action: string, rolesInput: unknown): boolean {
  const requiredPermission = getRequiredPermission(action);
  if (!requiredPermission) {
    return false;
  }

  const roles = normalizeRoles(rolesInput);
  const permissions = getPermissionsForRoles(roles);
  return permissions.includes(requiredPermission);
}

export function forbiddenActionResponse(action: string, rolesInput: unknown) {
  const roles = normalizeRoles(rolesInput);
  const requiredPermission = getRequiredPermission(action);

  return {
    error: "Forbidden",
    action,
    requiredPermission,
    roles,
  };
}
