"use client";

import React, { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { AddServiceButton } from "@/components/add-service-button";
import { LoadingPanel, ErrorPanel, EmptyState } from "./ui-state";
import { apiGet } from "@/lib/ui-api";
import type { ProjectInfo } from "@/lib/types";
import { Database } from "lucide-react";

const SERVICE_ICONS: Record<string, string> = {
  postgres: "DB",
  redis: "CA",
  minio: "S3",
  nats: "MQ",
  keycloak: "KC",
};

const SERVICE_LABELS: Record<string, string> = {
  postgres: "PostgreSQL",
  redis: "Redis",
  minio: "MinIO",
  nats: "NATS",
  keycloak: "Keycloak",
};

const SERVICE_DESCRIPTIONS: Record<string, Record<string, string>> = {
  postgres: {
    shared: "Shared PostgreSQL from platform-shared namespace",
    dedicated: "Dedicated PostgreSQL instance with isolated storage",
  },
  redis: {
    shared: "Shared Redis from platform-shared namespace",
    dedicated: "Dedicated Redis instance with persistent storage",
  },
  minio: {
    shared: "Shared MinIO object storage from platform-shared",
    dedicated: "Dedicated MinIO instance with isolated buckets",
  },
  nats: {
    shared: "Shared NATS messaging from platform-shared",
    dedicated: "Dedicated NATS instance for event streaming",
  },
  keycloak: {
    shared: "Keycloak realm provisioned in platform-shared",
    dedicated: "Keycloak realm provisioned in platform-shared",
  },
};

const CATEGORY_LABELS: Record<string, string> = {
  postgres: "Database",
  redis: "Cache",
  minio: "Storage",
  nats: "Messaging",
  keycloak: "Auth",
};

export function ProjectServicesClient({ name }: { name: string }) {
  const [project, setProject] = useState<ProjectInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiGet<ProjectInfo>(`/api/projects/${name}`);
      setProject(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load project services");
    } finally {
      setLoading(false);
    }
  }, [name]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  if (loading) return <LoadingPanel message="Syncing services..." />;
  if (error) return <ErrorPanel message={error} onRetry={fetchData} />;
  if (!project) return null;

  const serviceEntries = Object.entries(project.services || {});
  const activeServices = serviceEntries.filter(([, mode]) => mode !== "none");
  const configuredTypes = activeServices.map(([svc]) => svc);

  return (
    <div className="space-y-4 animate-in fade-in duration-500">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">
          Services ({activeServices.length})
        </h2>
        <AddServiceButton projectName={name} existingServices={configuredTypes} />
      </div>

      {activeServices.length === 0 ? (
        <EmptyState
          icon={<Database className="h-10 w-10 text-[var(--color-text-muted)] opacity-50" />}
          title="No managed services"
          message="This project doesn't have any databases, caches, or other managed infrastructure services configured yet."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {activeServices.map(([svc, mode]) => {
            const liveServices = project.live?.services?.filter((s) =>
              s.name?.includes(svc)
            );
            const hasLive = liveServices && liveServices.length > 0;

            return (
              <Link
                key={svc}
                href={`/projects/${name}/services/${svc}`}
                className="group rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-[var(--shadow-sm)] hover:border-[var(--color-accent)]/30 transition-all hover:shadow-md"
              >
                <div className="flex items-start gap-4">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[var(--color-accent)]/10 text-sm font-bold text-[var(--color-accent)] transition-colors group-hover:bg-[var(--color-accent)]/20">
                    {SERVICE_ICONS[svc] || svc.slice(0, 2).toUpperCase()}
                  </span>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-lg font-semibold group-hover:text-[var(--color-accent)] transition-colors">
                        {SERVICE_LABELS[svc] || svc}
                      </h3>
                      <div className="flex items-center gap-1.5">
                        <span className="rounded-full bg-[var(--color-bg)] px-2 py-0.5 text-[10px] font-medium text-[var(--color-text-faint)] uppercase tracking-wide">
                          {CATEGORY_LABELS[svc] || "Service"}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                            mode === "dedicated"
                              ? "bg-violet-500/10 text-violet-300 border-violet-500/20"
                              : "bg-sky-500/10 text-sky-300 border-sky-500/20"
                          }`}
                        >
                          {mode}
                        </span>
                      </div>
                    </div>
                    <p className="mt-1 text-xs text-[var(--color-text-muted)] leading-relaxed">
                      {SERVICE_DESCRIPTIONS[svc]?.[mode as string] ||
                        `${mode} ${svc} instance`}
                    </p>
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-[var(--color-border)] pt-4">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-block h-2 w-2 rounded-full ${
                        hasLive
                          ? "bg-emerald-500 animate-pulse shadow-[0_0_8px_rgba(16,185,129,0.5)]"
                          : "bg-zinc-500"
                      }`}
                    />
                    <span className="text-xs font-medium text-[var(--color-text-muted)]">
                      {hasLive ? "Active" : "Not deployed"}
                    </span>
                  </div>
                  <span className="text-xs font-medium text-[var(--color-accent)] opacity-0 group-hover:opacity-100 transition-opacity translate-x-1 group-hover:translate-x-0">
                    Manage service →
                  </span>
                </div>

                {liveServices?.map((s) => (
                  <div
                    key={s.name}
                    className="mt-3 rounded-lg bg-[var(--color-bg)]/50 border border-[var(--color-border)]/50 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[var(--color-text-muted)]">
                        {s.name}
                      </span>
                      <span className="text-[var(--color-text-faint)] font-mono">
                        {s.clusterIP}
                      </span>
                    </div>
                    <div className="mt-1 text-[var(--color-text-faint)] opacity-70">
                      ports:{" "}
                      {s.ports.map((p) => `${p.port}/${p.protocol}`).join(", ")}
                    </div>
                  </div>
                ))}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
