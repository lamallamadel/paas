import fs from "fs";
import path from "path";
import { auditDir } from "./runtime-config";
export {
  canPerformAction,
  forbiddenActionResponse,
  getPermissionsForRoles,
  getRequiredPermission,
  normalizeRoles,
  type PlatformPermission,
  type PlatformRole,
} from "./permissions";

const AUDIT_DIR = auditDir;
const AUDIT_LOG = path.join(AUDIT_DIR, "dashboard-actions.log");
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
  fs.mkdirSync(AUDIT_DIR, { recursive: true });
  fs.appendFileSync(
    AUDIT_LOG,
    `${JSON.stringify({
      ts: new Date().toISOString(),
      ...entry,
    })}\n`
  );
}
