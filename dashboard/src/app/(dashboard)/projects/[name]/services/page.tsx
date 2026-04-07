import { getProjectInfo } from "@/lib/paas-cli";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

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
          {activeServices.map(([svc, mode]) => (
            <div
              key={svc}
              className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold capitalize">{svc}</h3>
                <span
                  className={`px-2 py-0.5 rounded-full text-xs font-medium border ${
                    mode === "dedicated"
                      ? "bg-[var(--color-accent)]/15 text-[var(--color-accent)] border-[var(--color-accent)]/30"
                      : "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                  }`}
                >
                  {mode}
                </span>
              </div>
              <p className="mt-2 text-sm text-[var(--color-text-muted)]">
                {mode === "shared"
                  ? `Using shared ${svc} from platform-shared namespace`
                  : `Dedicated ${svc} instance provisioned within project namespace`}
              </p>
              {/* Live service status from project.live.services */}
              {project.live?.services
                ?.filter((s) => s.name?.includes(svc))
                .map((s) => (
                  <div
                    key={s.name}
                    className="mt-3 text-xs text-[var(--color-text-muted)] border-t border-[var(--color-border)] pt-2"
                  >
                    <span className="font-mono">{s.name}</span>
                    <span className="ml-2">{s.clusterIP}</span>
                    <span className="ml-2">
                      ports: {s.ports.map((p) => p.port).join(", ")}
                    </span>
                  </div>
                ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
