import fs from "fs";
import path from "path";
import { auditDir } from "./runtime-config";

const AUDIT_DIR = auditDir;
const AUDIT_LOG = path.join(AUDIT_DIR, "dashboard-actions.log");
const WINDOW_MS = 60_000;
const MAX_ACTIONS_PER_WINDOW = 10;
const hits = new Map<string, number[]>();

export type PlatformRole =
  | "platform-admin"
  | "operator"
  | "auditor"
  | "viewer";

export type PlatformPermission =
  | "apps:read"
  | "apps:diagnose"
  | "apps:deploy"
  | "apps:restart"
  | "apps:delete";

const ROLE_PERMISSIONS: Record<PlatformRole, PlatformPermission[]> = {
  "platform-admin": [
    "apps:read",
    "apps:diagnose",
    "apps:deploy",
    "apps:restart",
    "apps:delete",
  ],
  operator: [
    "apps:read",
    "apps:diagnose",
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

const ACTION_PERMISSIONS: Record<string, PlatformPermission> = {
  get: "apps:read",
  list: "apps:read",
  manifests: "apps:read",
  diff: "apps:diagnose",
  logs: "apps:diagnose",
  events: "apps:diagnose",
  doctor: "apps:diagnose",
  validate: "apps:diagnose",
  deploy: "apps:deploy",
  restart: "apps:restart",
  delete: "apps:delete",
};

export function getRequesterId(headers: Headers): string {
  return (
    headers.get("x-forwarded-for") ||
    headers.get("x-real-ip") ||
    headers.get("x-vercel-forwarded-for") ||
    "local-user"
  );
}

export function checkRateLimit(action: string, requesterId: string): boolean {
  const key = `${action}:${requesterId}`;
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((timestamp) => now - timestamp < WINDOW_MS);
  recent.push(now);
  hits.set(key, recent);
  return recent.length <= MAX_ACTIONS_PER_WINDOW;
}

export function auditAction(entry: {
  action: string;
  appName: string;
  requesterId: string;
  outcome: "success" | "error" | "rate_limited" | "forbidden";
  detail?: string;
}) {
  fs.mkdirSync(AUDIT_DIR, { recursive: true });
  fs.appendFileSync(
    AUDIT_LOG,
    `${JSON.stringify({
      ts: new Date().toISOString(),
      ...entry,
    })}\n`
  );
}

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

export function getPermissionsForRoles(roles: PlatformRole[]): PlatformPermission[] {
  return Array.from(
    new Set(
      roles.flatMap((role) => ROLE_PERMISSIONS[role] ?? [])
    )
  );
}

export function getRequiredPermission(action: string): PlatformPermission | null {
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
