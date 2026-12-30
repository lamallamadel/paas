"use client";

import { YamlViewer } from "@/components/yaml-viewer";
import { usePolled } from "@/lib/use-polled";
import { ErrorPanel, LoadingPanel } from "./ui-state";

/** Kubernetes files generated from the contract of an app. */
export function ManifestsView({ appName }: { appName: string }) {
  const { data, error, reload } = usePolled<{ manifests?: { name: string; content: string }[] }>(
    `/api/apps/${appName}/manifests`,
    "Les manifestes n’ont pas pu être générés.",
    0
  );
  if (!data) return error ? <ErrorPanel message={error} onRetry={reload} /> : <LoadingPanel message="Génération des manifestes…" />;
  return <YamlViewer manifests={data.manifests ?? []} />;
}
