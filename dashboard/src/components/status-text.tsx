export type StatusTone = "ok" | "attention" | "error" | "progress" | "unknown";

const DOTS: Record<StatusTone, string> = {
  ok: "bg-[var(--color-success)]",
  attention: "bg-[var(--color-warning)]",
  error: "bg-[var(--color-error)]",
  progress: "bg-[var(--color-primary)]",
  unknown: "bg-[var(--color-text-muted)]",
};

/** Colored dot plus plain text, so the state never relies on color alone. */
export function StatusText({ tone, children }: { tone: StatusTone; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap text-sm">
      <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${DOTS[tone]}`} />
      {children}
    </span>
  );
}
