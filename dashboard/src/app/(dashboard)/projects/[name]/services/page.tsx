import { getProjectInfo } from "@/lib/paas-cli";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

const SERVICE_ICONS: Record<string, string> = {
  postgres: "PG",
  redis: "RD",
  minio: "S3",
  nats: "MQ",
  keycloak: "KC",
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

export default async function ProjectServicesPage({
  params,
}: {
  params: Promise<{ name: string }>;
}) {
  const { name } = await params;
  let project;
  try {
    project = getProjectInfo(name);
  } catch {
    notFound();
  }

  const serviceEntries = Object.entries(project.services || {});
  const activeServices = serviceEntries.filter(([, mode]) => mode !== "none");

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold">
        Services ({activeServices.length})
      </h2>

      {activeServices.length === 0 ? (
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-8 text-center text-[var(--color-text-muted)]">
          No managed services configured for this project.
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {activeServices.map(([svc, mode]) => {
            const liveServices = project.live?.services?.filter((s) =>
              s.name?.includes(svc)
            );
            const hasLive = liveServices && liveServices.length > 0;

            return (
              <div
                key={svc}
                className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-sm)] hover:border-[var(--color-accent)]/30 transition-colors"
              >
                <div className="flex items-start gap-3">
                  {/* Icon */}
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--color-accent)]/10 text-sm font-bold text-[var(--color-accent)]">
                    {SERVICE_ICONS[svc] || svc.slice(0, 2).toUpperCase()}
                  </span>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-base font-semibold capitalize">
                        {svc}
                      </h3>
                      <span
                        className={`px-2 py-0.5 rounded-full text-xs font-medium border ${
                          mode === "dedicated"
                            ? "bg-[var(--color-primary-highlight)] text-[var(--color-primary)] border-[var(--color-primary)]/30"
                            : "bg-[var(--color-accent)]/10 text-[var(--color-accent)] border-[var(--color-accent)]/20"
                        }`}
                      >
                        {mode}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                      {SERVICE_DESCRIPTIONS[svc]?.[mode as string] ||
                        `${mode} ${svc} instance`}
                    </p>
                  </div>
                </div>

                {/* Status indicator */}
                <div className="mt-3 flex items-center gap-2">
                  <span
                    className={`inline-block h-2 w-2 rounded-full ${
                      hasLive
                        ? "bg-[var(--color-success)] animate-pulse"
                        : "bg-[var(--color-text-faint)]"
                    }`}
                  />
                  <span className="text-xs text-[var(--color-text-muted)]">
                    {hasLive ? "Active" : "Not deployed"}
                  </span>
                </div>

                {/* Live details */}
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
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
