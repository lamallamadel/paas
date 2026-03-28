import { GlobalHealth } from "@/components/global-health";
import { DatabaseModule } from "@/components/modules/database-module";
import { CacheModule } from "@/components/modules/cache-module";
import { StorageModule } from "@/components/modules/storage-module";
import { EdgeModule } from "@/components/modules/edge-module";
import { ObservabilityModule } from "@/components/modules/observability-module";

export const dynamic = "force-dynamic";

export default function InfrastructurePage() {
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold">Infrastructure</h1>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">
          Platform health and infrastructure modules
        </p>
      </div>

      <GlobalHealth />

      <section>
        <h2 className="text-xl font-semibold mb-4">Core Infrastructure</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <DatabaseModule />
          <CacheModule />
          <StorageModule />
        </div>
      </section>

      <section>
        <h2 className="text-xl font-semibold mb-4">Traffic & Observability</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <EdgeModule />
          <ObservabilityModule />
        </div>
      </section>
    </div>
  );
}
