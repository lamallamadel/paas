import { getContract } from "@/lib/contracts";
import { notFound } from "next/navigation";
import Link from "next/link";
import { StatusBadge } from "@/components/status-badge";

export const dynamic = "force-dynamic";

export default async function AppDetailPage({
  params,
}: {
  params: Promise<{ name: string }>;
}) {
  const { name } = await params;
  const app = getContract(name);

  if (!app) {
    notFound();
  }

  const sections = [
    { label: "Overview", href: `/apps/${name}`, active: true },
    { label: "Manifests", href: `/apps/${name}/manifests`, active: false },
  ];

  return (
    <div>
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-sm text-[var(--color-text-muted)] mb-4">
        <Link href="/" className="hover:text-[var(--color-text)] transition-colors">
          Apps
        </Link>
        <span>/</span>
        <span className="text-[var(--color-text)]">{app.name}</span>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 border-b border-[var(--color-border)] mb-6">
        {sections.map((s) => (
          <Link
            key={s.label}
            href={s.href}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              s.active
                ? "border-[var(--color-accent)] text-[var(--color-text)]"
                : "border-transparent text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
            }`}
          >
            {s.label}
          </Link>
        ))}
      </div>

      {/* App Info */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
          <h2 className="text-sm font-semibold text-[var(--color-text-muted)] uppercase tracking-wide mb-4">
            Identity
          </h2>
          <dl className="space-y-3">
            <InfoRow label="Name" value={app.name} />
            <InfoRow label="Namespace" value={app.namespace} />
            <InfoRow label="Image" value={app.image} mono />
            <InfoRow label="Replicas" value={String(app.replicas ?? 1)} />
            <InfoRow label="Profile" value={app.profile} />
            <InfoRow label="Scope" value={app.scope ?? "project"} />
            <InfoRow label="Status">
              <StatusBadge status="running" />
            </InfoRow>
          </dl>
        </div>

        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
          <h2 className="text-sm font-semibold text-[var(--color-text-muted)] uppercase tracking-wide mb-4">
            Network
          </h2>
          <dl className="space-y-3">
            <InfoRow label="Port" value={app.port ? String(app.port) : "—"} />
            <InfoRow label="Health Path" value={app.healthPath} mono />
            {app.ingress?.host && (
              <>
                <InfoRow label="Host" value={app.ingress.host} mono />
                <InfoRow label="Ingress Class" value={app.ingress.className ?? "—"} />
                {app.ingress.middleware && (
                  <InfoRow label="Middleware" value={app.ingress.middleware} mono />
                )}
              </>
            )}
            {app.url && (
              <div className="flex items-center justify-between">
                <dt className="text-sm text-[var(--color-text-muted)]">URL</dt>
                <dd>
                  <a
                    href={app.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sm text-[var(--color-accent)] hover:underline"
                  >
                    {app.url} ↗
                  </a>
                </dd>
              </div>
            )}
          </dl>
        </div>

        {app.resources && (
          <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
            <h2 className="text-sm font-semibold text-[var(--color-text-muted)] uppercase tracking-wide mb-4">
              Resources
            </h2>
            <dl className="space-y-3">
              {app.resources.requests && (
                <>
                  <InfoRow
                    label="CPU Request"
                    value={app.resources.requests.cpu ?? "—"}
                  />
                  <InfoRow
                    label="Memory Request"
                    value={app.resources.requests.memory ?? "—"}
                  />
                </>
              )}
              {app.resources.limits && (
                <>
                  <InfoRow
                    label="CPU Limit"
                    value={app.resources.limits.cpu ?? "—"}
                  />
                  <InfoRow
                    label="Memory Limit"
                    value={app.resources.limits.memory ?? "—"}
                  />
                </>
              )}
            </dl>
          </div>
        )}

        {app.configMapData && Object.keys(app.configMapData).length > 0 && (
          <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
            <h2 className="text-sm font-semibold text-[var(--color-text-muted)] uppercase tracking-wide mb-4">
              Config
            </h2>
            <dl className="space-y-3">
              {Object.entries(app.configMapData).map(([key, value]) => (
                <InfoRow key={key} label={key} value={value} mono />
              ))}
            </dl>
          </div>
        )}

        {app.pvcMounts && app.pvcMounts.length > 0 && (
          <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-5 lg:col-span-2">
            <h2 className="text-sm font-semibold text-[var(--color-text-muted)] uppercase tracking-wide mb-4">
              Volumes
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[var(--color-text-muted)]">
                    <th className="pb-2 font-medium">Name</th>
                    <th className="pb-2 font-medium">Claim</th>
                    <th className="pb-2 font-medium">Mount Path</th>
                    <th className="pb-2 font-medium">Size</th>
                  </tr>
                </thead>
                <tbody>
                  {app.pvcMounts.map((pvc) => (
                    <tr
                      key={pvc.name}
                      className="border-t border-[var(--color-border)]"
                    >
                      <td className="py-2">{pvc.name}</td>
                      <td className="py-2 font-mono text-xs">{pvc.claimName}</td>
                      <td className="py-2 font-mono text-xs">{pvc.mountPath}</td>
                      <td className="py-2">{pvc.size ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Contract path */}
      <div className="mt-6 text-xs text-[var(--color-text-muted)]">
        Contract: <code className="bg-[var(--color-bg)] px-1.5 py-0.5 rounded">{app.contractPath}</code>
      </div>
    </div>
  );
}

function InfoRow({
  label,
  value,
  mono,
  children,
}: {
  label: string;
  value?: string;
  mono?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between">
      <dt className="text-sm text-[var(--color-text-muted)]">{label}</dt>
      <dd className={`text-sm ${mono ? "font-mono text-xs" : ""}`}>
        {children ?? value}
      </dd>
    </div>
  );
}
