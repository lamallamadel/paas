import type { EnvVar } from "./types";

/** Every variable an app receives, by name: its own ones, then those of its configuration. */
export function appVariables(app: { env?: EnvVar[] | null; configMapData?: Record<string, string> | null }): EnvVar[] {
  const own = app.env ?? [];
  const names = new Set(own.map((item) => item.name));
  const configured = Object.entries(app.configMapData ?? {})
    .filter(([name]) => !names.has(name))
    .map(([name, value]) => ({ name, value: String(value) }));
  return [...own, ...configured].sort((left, right) => left.name.localeCompare(right.name));
}
