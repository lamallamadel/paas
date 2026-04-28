import Link from "next/link";
import { getProjectInfoViaControlPlane } from "@/lib/control-plane-client";
import { notFound } from "next/navigation";
import { AddServiceButton } from "@/components/add-service-button";

export const dynamic = "force-dynamic";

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

export default async function ProjectServicesPage({
  params,
}: {
  params: Promise<{ name: string }>;
}) {
  const { name } = await params;
  const project = await getProjectInfoViaControlPlane(name);

  if (!project) {
    notFound();
  }

  const serviceEntries = Object.entries(project.services || {});
  const activeServices = serviceEntries.filter(([, mode]) => mode !== "none");
  const configuredTypes = activeServices.map(([svc]) => svc);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">
          Services ({activeServices.length})
        </h2>
        <AddServiceButton projectName={name} existingServices={configuredTypes} />
      </div>

      {activeServices.length === 0 ? (
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-8 text-center">
          <p className="text-[var(--color-text-muted)]">
            No managed services configured for this project.
          </p>
          <p className="mt-2 text-sm text-[var(--color-text-faint)]">
            Add a database, cache, storage, or messaging service to get started.
          </p>
        </div>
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
                className="group rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-sm)] hover:border-[var(--color-accent)]/30 transition-colors"
              >
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--color-accent)]/10 text-sm font-bold text-[var(--color-accent)]">
                    {SERVICE_ICONS[svc] || svc.slice(0, 2).toUpperCase()}
                  </span>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-base font-semibold group-hover:text-[var(--color-accent)] transition-colors">
                        {SERVICE_LABELS[svc] || svc}
                      </h3>
                      <div className="flex items-center gap-1.5">
                        <span className="rounded-full bg-[var(--color-bg)] px-2 py-0.5 text-[10px] font-medium text-[var(--color-text-faint)] uppercase tracking-wide">
                          {CATEGORY_LABELS[svc] || "Service"}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-xs font-medium border ${
                            mode === "dedicated"
                              ? "bg-violet-500/10 text-violet-300 border-violet-500/20"
                              : "bg-sky-500/10 text-sky-300 border-sky-500/20"
                          }`}
                        >
                          {mode}
                        </span>
                      </div>
                    </div>
                    <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                      {SERVICE_DESCRIPTIONS[svc]?.[mode as string] ||
                        `${mode} ${svc} instance`}
                    </p>
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-block h-2 w-2 rounded-full ${
                        hasLive
                          ? "bg-emerald-500 animate-pulse"
                          : "bg-zinc-500"
                      }`}
                    />
                    <span className="text-xs text-[var(--color-text-muted)]">
                      {hasLive ? "Active" : "Not deployed"}
                    </span>
                  </div>
                  <span className="text-xs text-[var(--color-text-faint)] opacity-0 group-hover:opacity-100 transition-opacity">
                    View details →
                  </span>
                </div>

                {liveServices?.map((s) => (
                  <div
                    key={s.name}
                    className="mt-3 rounded-md bg-[var(--color-bg)] px-3 py-2 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[var(--color-text-muted)]">
                        {s.name}
                      </span>
                      <span className="text-[var(--color-text-faint)]">
                        {s.clusterIP}
                      </span>
                    </div>
                    <div className="mt-1 text-[var(--color-text-faint)]">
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
