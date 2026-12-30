import type { PlatformStatus } from "./platform";

const SCORES: Record<PlatformStatus, number> = { error: 3, warn: 2, unknown: 1, ok: 0 };

/** What needs a look comes first. */
export function computePriority<T extends { status: PlatformStatus }>(modules: T[]): T[] {
  return [...modules].sort((a, b) => SCORES[b.status] - SCORES[a.status]);
}
