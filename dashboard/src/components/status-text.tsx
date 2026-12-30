import type { HealthState } from "@/lib/project-health";

export type StatusTone = "ok" | "attention" | "error" | "progress" | "unknown";

const DOTS: Record<StatusTone, string> = {
  ok: "bg-[var(--color-success)]",
  attention: "bg-[var(--color-warning)]",
  error: "bg-[var(--color-error)]",
  progress: "bg-[var(--color-primary)]",
  unknown: "bg-[var(--color-text-muted)]",
};

const HEALTH: Record<HealthState, { tone: StatusTone; label: string }> = {
  running: { tone: "ok", label: "En ligne" },
  pending: { tone: "attention", label: "En attente" },
  error: { tone: "error", label: "En erreur" },
  unknown: { tone: "unknown", label: "Inconnu" },
  idle: { tone: "unknown", label: "Non déployé" },
};

export function StatusDot({ tone }: { tone: StatusTone }) {
  return <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${DOTS[tone]}`} />;
}

/** Colored dot plus plain text, so the state never relies on color alone. */
export function StatusText({ tone, children }: { tone: StatusTone; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap text-sm">
      <StatusDot tone={tone} />
      {children}
    </span>
  );
}

export function HealthText({ state }: { state: HealthState }) {
  const { tone, label } = HEALTH[state] ?? HEALTH.unknown;
  return <StatusText tone={tone}>{label}</StatusText>;
}

/** Name of an app with its state, for places too small for a full line. */
export function HealthTag({ state, children }: { state: HealthState; children: React.ReactNode }) {
  const { tone, label } = HEALTH[state] ?? HEALTH.unknown;
  return (
    <span
      title={label}
      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--color-border)] px-2 py-0.5 text-[13px] text-[var(--color-text-muted)]"
    >
      <StatusDot tone={tone} />
      {children}
      <span className="sr-only"> : {label}</span>
    </span>
  );
}
