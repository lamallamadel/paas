/** Shared look of the panels, buttons and messages. */

export const SERVICES: Record<string, { label: string; icon: string; category: string; description: string }> = {
  postgres: { label: "PostgreSQL", icon: "DB", category: "Base de données", description: "Base de données relationnelle" },
  redis: { label: "Redis", icon: "CA", category: "Cache", description: "Cache et sessions" },
  s3: { label: "Stockage objet", icon: "S3", category: "Stockage", description: "Fichiers, compatible S3, hébergés par OVHcloud" },
  nats: { label: "NATS", icon: "MQ", category: "Messagerie", description: "Messagerie entre applications" },
  keycloak: { label: "Keycloak", icon: "KC", category: "Connexion", description: "Connexion et gestion des comptes" },
};

export const SERVICE_MODES: Record<string, string> = { shared: "Hébergé", dedicated: "Dédié" };

export const panel =
  "rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-sm)]";
export const sectionTitle =
  "text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--color-text-muted)]";

const button =
  "inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-all disabled:cursor-not-allowed disabled:opacity-50";
export const primaryButton = `${button} bg-[var(--color-accent)] text-white shadow-sm enabled:hover:opacity-90`;
export const secondaryButton = `${button} border border-[var(--color-border)] text-[var(--color-text-muted)] enabled:hover:bg-[var(--color-surface-hover)] enabled:hover:text-[var(--color-text)]`;
export const dangerButton = `${button} border border-red-500/30 text-red-400 enabled:hover:bg-red-500/10`;
export const field =
  "w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-sm text-[var(--color-text)] placeholder:text-[var(--color-text-faint)] focus:border-[var(--color-accent)] focus:outline-none";

export function Warnings({ items }: { items: string[] }) {
  return [...new Set(items)].map((text) => (
    <div
      key={text}
      className="rounded-xl border border-amber-500/30 bg-[var(--color-warning-highlight)] px-4 py-3 text-sm text-amber-300 shadow-[var(--shadow-sm)] [overflow-wrap:anywhere]"
    >
      {text}
    </div>
  ));
}
