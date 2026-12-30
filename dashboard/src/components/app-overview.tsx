"use client";

import { appHealth, readableWarning } from "@/lib/project-health";
import type { AppInfo } from "@/lib/types";
import { AppActions } from "./app-actions";
import { AppStatusBanner } from "./app-status-banner";
import { panel, sectionTitle, Warnings } from "./detail";
import { StatusBadge } from "./status-badge";

export function AppOverview({
  app,
  loading,
  stale,
  onChanged,
}: {
  app: AppInfo;
  loading: boolean;
  stale: boolean;
  onChanged: () => void;
}) {
  const warnings = app.warnings.map(readableWarning);
  if (stale) warnings.push("La dernière actualisation a échoué : ces informations peuvent être périmées.");

  return (
    <div>
      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-3xl font-semibold tracking-tight">{app.name}</h1>
            <StatusBadge status={appHealth(app).state} />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[var(--color-text-muted)]">
            <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg)] px-2 py-0.5 font-mono uppercase tracking-[0.14em]">
              {app.namespace}
            </span>
            <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg)] px-2 py-0.5 uppercase tracking-[0.14em]">
              {app.profile}
            </span>
          </div>
        </div>
        <div className="rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-[11px] uppercase tracking-[0.16em] text-[var(--color-text-muted)]">
          {loading ? "Actualisation…" : "Actualisé toutes les 10 s"}
        </div>
      </div>

      <AppStatusBanner app={app} />

      {warnings.length > 0 && (
        <div className="mb-6 space-y-3">
          <Warnings items={warnings} />
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Panel title="Identité">
          <InfoRow label="Image" value={app.image} mono />
          <InfoRow label="Instances demandées" value={String(app.replicas ?? 1)} />
          <InfoRow label="Profil" value={app.profile} />
          <InfoRow label="Portée" value={!app.scope || app.scope === "project" ? "projet" : app.scope} />
          <InfoRow label="Contrat" value={app.contract} mono />
        </Panel>

        <Panel title="Réseau">
          <InfoRow label="Port" value={app.port ? String(app.port) : "—"} />
          <InfoRow label="Chemin de santé" value={app.healthPath ?? "—"} mono />
          <InfoRow label="Adresse" value={app.ingress?.host ?? "—"} mono />
          <InfoRow label="Entrée" value={app.ingress?.className ?? "—"} />
          {app.url && (
            <div className="flex items-center justify-between">
              <dt className="text-sm text-[var(--color-text-muted)]">Lien</dt>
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
        </Panel>

        <AppActions app={app} onChanged={onChanged} />

        <Panel title="Déploiements">
          {app.live.deployments.length === 0 ? (
            <EmptyState label="Aucun déploiement en cours" />
          ) : (
            <div className="space-y-3">
              {app.live.deployments.map((deployment) => (
                <div key={deployment.name} className="rounded-lg bg-[var(--color-bg)] px-3 py-3">
                  <div className="font-medium">{deployment.name}</div>
                  <div className="mt-1 text-sm text-[var(--color-text-muted)]">
                    {deployment.readyReplicas}/{deployment.replicas} prêtes ·{" "}
                    {deployment.availableReplicas ?? 0} disponibles
                  </div>
                  {deployment.image && (
                    <div className="mt-1 text-xs font-mono text-[var(--color-text-muted)] [overflow-wrap:anywhere]">
                      {deployment.image}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel title="Pods">
          {app.live.pods.length === 0 ? (
            <EmptyState label="Aucun pod" />
          ) : (
            <div className="space-y-3">
              {app.live.pods.map((pod) => (
                <div key={pod.name} className="rounded-lg bg-[var(--color-bg)] px-3 py-3">
                  <div className="font-medium [overflow-wrap:anywhere]">{pod.name}</div>
                  <div className="mt-1 text-sm text-[var(--color-text-muted)]">
                    {pod.phase} · {pod.readyContainers}/{pod.totalContainers} prêts ·{" "}
                    {pod.restartCount} redémarrage{pod.restartCount > 1 ? "s" : ""}
                  </div>
                  {pod.waitingReason && (
                    <div className="mt-1 text-xs text-amber-300">{pod.waitingReason}</div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel title="Services">
          {app.live.services.length === 0 ? (
            <EmptyState label="Aucun service" />
          ) : (
            <div className="space-y-3">
              {app.live.services.map((service) => (
                <div key={service.name} className="rounded-lg bg-[var(--color-bg)] px-3 py-3">
                  <div className="font-medium">{service.name}</div>
                  <div className="mt-1 text-sm text-[var(--color-text-muted)]">
                    {service.type ?? "ClusterIP"} ·{" "}
                    {service.ports.map((port) => port.port).filter(Boolean).join(", ")}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel title="Adresses publiques">
          {app.live.ingresses.length === 0 ? (
            <EmptyState label="Aucune adresse publique" />
          ) : (
            <div className="space-y-3">
              {app.live.ingresses.map((ingress) => (
                <div key={ingress.name} className="rounded-lg bg-[var(--color-bg)] px-3 py-3">
                  <div className="font-medium">{ingress.name}</div>
                  <div className="mt-1 text-sm text-[var(--color-text-muted)]">
                    {ingress.hosts.join(", ") || "Aucune adresse"}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}

function Panel({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`p-5 ${panel}`}>
      <h2 className={`mb-4 ${sectionTitle}`}>
        {title}
      </h2>
      {children}
    </div>
  );
}

function InfoRow({
  label,
  value,
  mono,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <dt className="shrink-0 text-sm text-[var(--color-text-muted)]">{label}</dt>
      <dd className={`min-w-0 text-right text-sm [overflow-wrap:anywhere] ${mono ? "font-mono text-xs" : ""}`}>{value}</dd>
    </div>
  );
}

function EmptyState({ label }: { label: string }) {
  return <p className="text-sm text-[var(--color-text-muted)]">{label}</p>;
}
