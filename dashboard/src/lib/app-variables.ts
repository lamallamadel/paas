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

/** When the value was typed in the dashboard, or null for any other variable. */
export function savedSecretDate(item: EnvVar): string | null {
  const reference = item.valueFrom?.secretKeyRef;
  if (reference?.name !== "paas-app-secrets") return null;
  const [, year, month, day, hour, minute, second] =
    /\.(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)\d*$/.exec(reference.key) ?? [];
  return year ? `${year}-${month}-${day}T${hour}:${minute}:${second}Z` : null;
}
