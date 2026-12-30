"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { field, panel, primaryButton } from "@/components/detail";
import { OperationSummary } from "@/components/operation-summary";
import { NAME, NAME_HELP } from "@/lib/app-draft";
import { extractOperationSummary, isPendingOperation, type OperationSummaryInfo } from "@/lib/operation-result";

export default function CreateProjectPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [operation, setOperation] = useState<OperationSummaryInfo | null>(null);

  const invalid = name !== "" && !NAME.test(name);
  const busy = submitting || isPendingOperation(operation);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    if (!NAME.test(name) || busy) return;
    setSubmitting(true);
    setError(null);
    setOperation(null);
    try {
      const response = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      const accepted = extractOperationSummary(data);
      if (isPendingOperation(accepted)) setOperation(accepted);
      else router.push(`/projects/${name}`);
    } catch (err) {
      setError((err instanceof Error && err.message) || "Le projet n’a pas pu être créé.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-lg space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Nouveau projet</h1>
        <p className="mt-1.5 text-sm text-[var(--color-text-muted)]">
          Un projet regroupe des applications et leurs services, isolés des autres projets.
        </p>
      </div>

      <form onSubmit={create} className={`space-y-6 p-6 ${panel}`}>
        <label className="block text-sm font-medium">
          <span className="mb-2 block">Nom du projet</span>
          <input
            value={name}
            onChange={(event) => setName(event.target.value.toLowerCase())}
            disabled={busy}
            required
            autoFocus
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-invalid={invalid}
            aria-describedby="project-name-help"
            className={field}
          />
        </label>
        <p
          id="project-name-help"
          className={`-mt-4 text-sm ${invalid ? "text-[var(--color-error)]" : "text-[var(--color-text-muted)]"}`}
        >
          {NAME_HELP} Il ne pourra pas être changé.
        </p>
        <button type="submit" disabled={!NAME.test(name) || busy} className={`w-full ${primaryButton}`}>
          Créer le projet
        </button>
      </form>

      <OperationSummary
        operation={operation}
        action="create-project"
        target={name}
        requesting={submitting}
        error={error}
        onSucceeded={() => router.push(`/projects/${name}`)}
        onFailed={setOperation}
      />
    </div>
  );
}
