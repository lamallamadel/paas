"use client";

import type { AppInfo } from "@/lib/types";
import { usePolled } from "@/lib/use-polled";
import { AppOverview } from "./app-overview";
import { ErrorPanel, LoadingPanel } from "./ui-state";

export function AppDetailClient({ name }: { name: string }) {
  const { data: app, error, reload } = usePolled<AppInfo>(
    `/api/apps/${name}`,
    "L’application n’a pas pu être chargée."
  );

  if (!app) return error ? <ErrorPanel message={error} onRetry={reload} /> : <LoadingPanel />;
  return <AppOverview app={app} stale={error !== null} onChanged={reload} />;
}
