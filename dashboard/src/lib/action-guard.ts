import { canPerformAction as canEverywhere, getRequiredPermission, normalizeRoles } from "./permissions";

export {
  forbiddenActionResponse,
  getPermissionsForRoles,
  getRequiredPermission,
  normalizeRoles,
  type PlatformPermission,
  type PlatformRole,
} from "./permissions";

const PLATFORM_ONLY = new Set(["projects:create", "platform:read", "platform:restart"]);

/**
 * First check of a route. What concerns a project also depends on its members:
 * the control plane knows them and refuses the others.
 */
export function canPerformAction(action: string, roles: unknown): boolean {
  const permission = getRequiredPermission(action);
  if (!permission) return false;
  return PLATFORM_ONLY.has(permission) ? canEverywhere(action, roles) : normalizeRoles(roles).length > 0;
}

const WINDOW_MS = 60_000;
const MAX_ACTIONS_PER_WINDOW = 10;
const hits = new Map<string, number[]>();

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
  console.log(
    JSON.stringify({
      ts: new Date().toISOString(),
      ...entry,
    })
  );
}
