"use client";

import type { AppInfo } from "@/lib/types";
import { usePolled } from "@/lib/use-polled";
import { AppOverview } from "./app-overview";
import { ErrorPanel, LoadingPanel } from "./ui-state";

export function AppDetailClient({ name }: { name: string }) {
  const { data, error, loading, reload } = usePolled<AppInfo>(`/api/apps/${name}`, "L’application n’a pas pu être chargée.");

  if (!data) return error ? <ErrorPanel message={error} onRetry={reload} /> : <LoadingPanel message={`Lecture de ${name}…`} />;
  return <AppOverview app={data} loading={loading} stale={Boolean(error)} onChanged={reload} />;
}
