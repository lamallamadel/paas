import Link from "next/link";
import type { LivePod } from "@/lib/types";
import { panel } from "./project-list";
import { StatusText } from "./status-text";

/** Building blocks shared by the project, app and service pages. */

export const SERVICES: Record<string, { label: string; description: string }> = {
  postgres: { label: "PostgreSQL", description: "Base de données relationnelle" },
  redis: { label: "Redis", description: "Cache et sessions" },
  s3: { label: "Stockage objet", description: "Fichiers, compatible S3, hébergés par OVHcloud" },
  nats: { label: "NATS", description: "Messagerie entre applications" },
  keycloak: { label: "Keycloak", description: "Connexion et gestion des comptes" },
};

export const SERVICE_MODES: Record<string, string> = { shared: "Hébergé", dedicated: "Dédié" };

export const row = "flex items-center justify-between gap-4 px-5 py-3.5 text-sm";
export const rowLink = `${row} transition-colors hover:bg-[var(--color-surface-hover)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--color-primary)]`;

const button =
  "inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg px-5 text-sm transition-colors disabled:cursor-default disabled:opacity-60";
export const primaryButton = `${button} bg-[var(--color-primary)] font-semibold text-[var(--color-text-inverse)] hover:bg-[var(--color-primary-hover)]`;
export const secondaryButton = `${button} border border-[var(--color-border)] font-medium hover:bg-[var(--color-surface-hover)]`;
export const dangerButton = `${button} border border-[var(--color-error)] font-medium text-[var(--color-error)] enabled:hover:bg-[var(--color-surface-hover)]`;
export const field =
  "h-11 w-full rounded-lg border border-[var(--color-text-muted)] bg-[var(--color-surface)] px-3 text-[15px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]";

export function Section({
  title,
  href,
  action,
  empty,
  children,
}: {
  title: string;
  href?: string;
  action?: React.ReactNode;
  empty?: string | false;
  children?: React.ReactNode;
}) {
  return (
    <section aria-label={title}>
      <div className="flex items-baseline justify-between gap-4 pb-3">
        <h2 className="text-base font-semibold">{title}</h2>
        {action}
        {href && (
          <Link href={href} className="text-sm text-[var(--color-primary)] hover:underline">
            Gérer
            <span className="sr-only"> : {title}</span>
          </Link>
        )}
      </div>
      {empty ? (
        <p className={`px-5 py-4 text-sm text-[var(--color-text-muted)] ${panel}`}>{empty}</p>
      ) : (
        <ul className={`divide-y divide-[var(--color-border)] ${panel}`}>{children}</ul>
      )}
    </section>
  );
}

/** Rows without a value are left out. */
export function Details({ title, rows }: { title: string; rows: Array<[string, React.ReactNode]> }) {
  const known = rows.filter(([, value]) => value !== null && value !== undefined && value !== "");
  if (known.length === 0) return null;
  return (
    <section aria-label={title}>
      <h2 className="pb-2 text-base font-semibold">{title}</h2>
      <dl className="divide-y divide-[var(--color-border)]">
        {known.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4 py-3 text-sm">
            <dt className="shrink-0 text-[var(--color-text-muted)]">{label}</dt>
            <dd className="min-w-0 text-right [overflow-wrap:anywhere]">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function Replicas({ value }: { value: string }) {
  return (
    <span className="tabular-nums text-[var(--color-text-muted)]" title="Instances prêtes / demandées">
      {value}
    </span>
  );
}

export function Issues({ items }: { items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div className={`px-5 py-4 text-sm ${panel}`}>
      <h2 className="text-sm font-semibold">À vérifier</h2>
      <ul className="mt-2 space-y-1">
        {[...new Set(items)].map((text) => (
          <li key={text} className="[overflow-wrap:anywhere]">
            {text}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function PodList({ pods }: { pods: LivePod[] }) {
  if (pods.length === 0) return null;
  return (
    <Section title="Pods">
      {pods.map((pod) => {
        const healthy = pod.phase === "Running" && pod.readyContainers === pod.totalContainers;
        return (
          <li
            key={pod.name}
            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-3.5 text-sm"
          >
            <span className="min-w-0 font-mono text-[13px] [overflow-wrap:anywhere]">{pod.name}</span>
            <span className="flex items-center gap-4">
              {pod.restartCount > 0 && (
                <span className="whitespace-nowrap text-[var(--color-text-muted)]">
                  {pod.restartCount} redémarrage{pod.restartCount > 1 ? "s" : ""}
                </span>
              )}
              <StatusText tone={healthy ? "ok" : pod.phase === "Failed" || pod.waitingReason ? "error" : "attention"}>
                {healthy ? "Prêt" : pod.waitingReason || pod.phase}
              </StatusText>
            </span>
          </li>
        );
      })}
    </Section>
  );
}
