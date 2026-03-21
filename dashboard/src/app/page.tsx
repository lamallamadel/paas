import Link from "next/link";
import { listApps } from "@/lib/paas-cli";
import { AppsList } from "@/components/apps-list";
import { DatabaseModule } from "@/components/modules/database-module";
import { CacheModule } from "@/components/modules/cache-module";
import { StorageModule } from "@/components/modules/storage-module";
import { EdgeModule } from "@/components/modules/edge-module";
import { ObservabilityModule } from "@/components/modules/observability-module";
import { GlobalHealth } from "@/components/global-health";
import { isReadOnlyMode } from "@/lib/runtime-config";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const apps = listApps();
  const readOnly = isReadOnlyMode;

  const riskSignals = apps.filter((app) => app.warnings.length > 0).length;
  const exposedApps = apps.filter((app) => Boolean(app.ingress?.host)).length;

  return (
    <div className="space-y-8">

      {/* HEADER */}
      <section className="rounded-xl border bg-[var(--color-surface)] p-6">
        <div className="flex justify-between items-start">
          <div>
            <h1 className="text-3xl font-semibold">PaaS Operational Reality</h1>
            <p className="text-sm opacity-70 mt-2">
              Federated control surface. Read → Understand → Act.
            </p>
          </div>

          {!readOnly && (
            <Link
              href="/apps/new"
              className="bg-[var(--color-accent)] text-white px-4 py-2 rounded-lg"
            >
              + Create App
            </Link>
          )}
        </div>

        <div className="grid grid-cols-4 gap-3 mt-6">
          <Metric label="Apps" value={apps.length} />
          <Metric label="Exposed" value={exposedApps} />
          <Metric label="Risk" value={riskSignals} />
          <Metric label="Mode" value={readOnly ? "RO" : "RW"} />
        </div>
      </section>

      {/* CORE INFRA */}
      
      <GlobalHealth />

<section id="infrastructure">
        <h2 className="text-xl font-semibold mb-4">Core Infrastructure</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <DatabaseModule />
          <CacheModule />
          <StorageModule />
        </div>
      </section>

      {/* EDGE + OBS */}
      <section id="control-plane">
        <h2 className="text-xl font-semibold mb-4">Traffic & Observability</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <EdgeModule />
          <ObservabilityModule />
        </div>
      </section>

      {/* APPS */}
      <section id="applications">
        <h2 className="text-xl font-semibold mb-4">Applications</h2>
        <AppsList initialApps={apps} />
      </section>

    </div>
  );
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="border rounded-lg p-4 text-center">
      <div className="text-xs opacity-60">{label}</div>
      <div className="text-xl font-semibold">{value}</div>
    </div>
  );
}
