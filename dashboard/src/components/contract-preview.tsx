"use client";

export function ContractPreview({
  yaml,
  valid,
  message,
  errors,
}: {
  yaml: string;
  /** null: nothing to check yet, or the check is running. */
  valid: boolean | null;
  message: string;
  errors: string[];
}) {
  return (
    <div className="min-w-0 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-sm)] overflow-hidden flex flex-col">
      <div className="px-4 py-3 border-b border-[var(--color-border)] flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-[var(--color-text-muted)]">
            Contrat généré
          </h3>
          <p role="status" className="mt-1 text-xs text-[var(--color-text-muted)]">
            {message}
          </p>
        </div>
        <span
          className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
            valid === null
              ? "bg-zinc-500/15 text-zinc-300"
              : valid
              ? "bg-emerald-500/15 text-emerald-300"
              : "bg-red-500/15 text-red-300"
          }`}
        >
          {valid === null ? "En attente" : valid ? "Valide" : "À corriger"}
        </span>
      </div>

      {errors.length > 0 && (
        <div className="border-b border-red-500/20 bg-red-500/10 px-4 py-3">
          <ul className="space-y-1 text-sm text-red-300">
            {errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        </div>
      )}

      <pre className="flex-1 overflow-auto p-4 text-sm font-mono leading-relaxed text-[var(--color-text)] whitespace-pre">
        {yaml}
      </pre>
    </div>
  );
}
