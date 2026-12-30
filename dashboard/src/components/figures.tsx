import { StatusDot, type StatusTone } from "./status-text";

export type Figure = {
  label: string;
  /** null while the value is not known: never shown as zero. */
  value: number | null;
  hint?: string;
  /** Only colors the dot, and only when there is something to count. */
  tone?: StatusTone;
};

/** Key figures in one panel, side by side. */
export function Figures({ label, items }: { label: string; items: Figure[] }) {
  return (
    <dl
      aria-label={label}
      className="grid grid-cols-2 gap-px overflow-hidden rounded-[14px] border border-[var(--color-border)] bg-[var(--color-border)] sm:grid-cols-4"
    >
      {items.map(({ label: name, value, hint, tone }) => (
        <div key={name} className="bg-[var(--color-surface)] px-5 py-4">
          <dt className="flex items-center gap-2 text-sm text-[var(--color-text-muted)]">
            {tone && <StatusDot tone={value ? tone : "unknown"} />}
            {name}
          </dt>
          <dd className="mt-1 text-[28px] font-semibold leading-tight">{value ?? "–"}</dd>
          {hint && <dd className="mt-0.5 text-[13px] text-[var(--color-text-muted)]">{hint}</dd>}
        </div>
      ))}
    </dl>
  );
}
