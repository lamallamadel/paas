export type PlatformRole =
  | "platform-admin"
  | "operator"
  | "auditor"
  | "viewer";

export type PlatformPermission =
  // App-level
  | "apps:read"
  | "apps:diagnose"
  | "apps:create"
  | "apps:deploy"
  | "apps:restart"
  | "apps:delete"
  // Project-level
  | "projects:read"
  | "projects:create"
  | "projects:deploy"
  | "projects:delete"
  // Service-level
  | "services:manage"
  // Platform-level
  | "platform:read"
  | "platform:restart"
  // Operations
  | "operations:read"
  | "audit:read";

export const ROLE_PERMISSIONS: Record<PlatformRole, PlatformPermission[]> = {
  "platform-admin": [
    "apps:read",
    "apps:diagnose",
    "apps:create",
    "apps:deploy",
    "apps:restart",
    "apps:delete",
    "projects:read",
    "projects:create",
    "projects:deploy",
    "projects:delete",
    "services:manage",
    "platform:read",
    "platform:restart",
    "operations:read",
    "audit:read",
  ],
  operator: [
    "apps:read",
    "apps:diagnose",
    "apps:create",
    "apps:deploy",
    "apps:restart",
    "projects:read",
    "projects:create",
    "projects:deploy",
    "services:manage",
    "platform:read",
    "operations:read",
    "audit:read",
  ],
  auditor: [
    "apps:read",
    "apps:diagnose",
    "projects:read",
    "platform:read",
    "operations:read",
    "audit:read",
  ],
  viewer: [
    "apps:read",
    "projects:read",
    "platform:read",
    "operations:read",
  ],
};

export const ACTION_PERMISSIONS: Record<string, PlatformPermission> = {
  // App actions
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
  rollback: "apps:deploy",
  hook: "apps:deploy",
  secret: "apps:deploy",
  revisions: "apps:read",
  restart: "apps:restart",
  delete: "apps:delete",
  build: "apps:deploy",

  // Project actions
  "project:read": "projects:read",
  "project:create": "projects:create",
  "project:deploy": "projects:deploy",
  "project:delete": "projects:delete",
  "project:status": "projects:read",
  "project:events": "projects:read",
  "project:diff": "apps:diagnose",
  "project:doctor": "apps:diagnose",
  "project:topology": "projects:read",

  // Service actions
  "service:get": "services:manage",
  "service:add": "services:manage",
  "service:remove": "services:manage",
  "service:attach": "services:manage",
  "service:detach": "services:manage",

  // Platform actions
  "platform:read": "platform:read",
  "platform:restart": "platform:restart",

  // Operations
  "operations:read": "operations:read",
  "audit:read": "audit:read",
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
