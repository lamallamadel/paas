"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { extractOperationSummary, isPendingOperation, type OperationSummaryInfo } from "@/lib/operation-result";
import { canPerformAction } from "@/lib/permissions";
import { dangerButton, field, secondaryButton } from "./detail";
import { Dialog } from "./dialog";
import { OperationSummary } from "./operation-summary";
import { panel } from "./project-list";

/** Deletes an app or a project, after its name has been typed. */
export function DeleteSection({
  kind,
  name,
  consequence,
  blocked,
  after,
}: {
  kind: "app" | "project";
  name: string;
  consequence: string;
  /** Why it cannot be deleted now. */
  blocked?: string | null;
  /** Page to open when it is gone. */
  after: string;
}) {
  const router = useRouter();
  const { data: session } = useSession();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [requesting, setRequesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [operation, setOperation] = useState<OperationSummaryInfo | null>(null);

  if (!canPerformAction(kind === "app" ? "delete" : "project:delete", session?.roles)) return null;

  const title = kind === "app" ? "Supprimer l’application" : "Supprimer le projet";

  async function remove(event: React.FormEvent) {
    event.preventDefault();
    if (typed !== name) return;
    setOpen(false);
    setRequesting(true);
    setError(null);
    setOperation(null);
    try {
      const response = await fetch(`/api/${kind}s/${name}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmName: name, purge: true }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || data.output);
      const accepted = extractOperationSummary(data);
      if (isPendingOperation(accepted)) setOperation(accepted);
      else router.push(after);
    } catch (err) {
      setError((err instanceof Error && err.message) || "La suppression a échoué.");
    } finally {
      setRequesting(false);
    }
  }

  return (
    <section aria-label={title}>
      <h2 className="pb-3 text-base font-semibold">{title}</h2>
      <div className={`flex flex-wrap items-center justify-between gap-4 p-5 text-sm ${panel}`}>
        <p className="min-w-0 max-w-prose flex-1 basis-72 text-[var(--color-text-muted)]">{blocked ?? consequence}</p>
        <button
          type="button"
          onClick={() => {
            setTyped("");
            setOpen(true);
          }}
          disabled={Boolean(blocked) || requesting || isPendingOperation(operation)}
          className={dangerButton}
        >
          Supprimer
        </button>
      </div>
      <div className="mt-4 empty:hidden">
        <OperationSummary
          operation={operation}
          action={kind === "app" ? "delete-app" : "delete-project"}
          target={name}
          requesting={requesting}
          error={error}
          onSucceeded={() => router.push(after)}
          onFailed={setOperation}
        />
      </div>

      <Dialog open={open} title={`${title} ${name} ?`} onClose={() => setOpen(false)}>
        <form onSubmit={remove} className="mt-3 space-y-5 text-sm">
          <p className="text-[var(--color-text-muted)]">{consequence}</p>
          <label className="block font-medium">
            <span className="mb-2 block">
              Saisissez <code className="font-mono">{name}</code> pour confirmer
            </span>
            <input
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              className={field}
            />
          </label>
          <div className="flex justify-end gap-3">
            <button type="button" onClick={() => setOpen(false)} className={secondaryButton}>
              Annuler
            </button>
            <button type="submit" disabled={typed !== name} className={dangerButton}>
              Supprimer définitivement
            </button>
          </div>
        </form>
      </Dialog>
    </section>
  );
}
