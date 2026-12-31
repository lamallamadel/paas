"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import { appVariables, savedSecretDate } from "@/lib/app-variables";
import { formatDate } from "@/lib/operations";
import { canPerformAction } from "@/lib/permissions";
import type { AppInfo, EnvVar } from "@/lib/types";
import { useAppAction } from "@/lib/use-app-action";
import { dangerButton, field, primaryButton, row, secondaryButton, Section } from "./detail";
import { Dialog } from "./dialog";
import { OperationSummary } from "./operation-summary";

const REFUSALS: Record<number, string> = {
  400: "Ce nom ou cette valeur n’est pas accepté. Vérifiez aussi qu’un service connecté ne fournit pas déjà cette variable.",
  403: "Votre rôle ne permet pas de modifier les secrets.",
  409: "Déployez d’abord le projet : son espace n’existe pas encore dans le cluster.",
};

function Value({ item }: { item: EnvVar }) {
  const saved = savedSecretDate(item);
  if (saved) return `Secret, enregistré le ${formatDate(saved)}`;
  if (item.valueFrom) return `Secret ${item.valueFrom.secretKeyRef.name}, clé ${item.valueFrom.secretKeyRef.key}`;
  return item.value ? <code className="text-[13px]">{item.value}</code> : "Vide";
}

export function AppVariablesSection({ app, onChanged }: { app: AppInfo; onChanged: () => Promise<unknown> | void }) {
  const { data: session } = useSession();
  const allowed = canPerformAction("secret", session?.roles);
  // The name of the secret to replace, or "" for a new one.
  const [editing, setEditing] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [changed, setChanged] = useState(false);
  const { run, requesting, summary } = useAppAction(app.name, () => {
    setChanged(false);
    void onChanged();
  });

  const variables = appVariables(app);

  async function send(method: "PUT" | "DELETE", body: { variable: string; value?: string }) {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/apps/${app.name}/secrets`, { method, body: JSON.stringify(body) });
      if (!response.ok) throw new Error(REFUSALS[response.status]);
      setEditing(null);
      setRemoving(null);
      setChanged(true);
      await onChanged();
    } catch (err) {
      setError((err instanceof Error && err.message) || "Le secret n’a pas pu être modifié.");
    } finally {
      setBusy(false);
    }
  }

  function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void send("PUT", { variable: editing || String(form.get("variable")).trim(), value: String(form.get("value")) });
  }

  const close = () => {
    setEditing(null);
    setRemoving(null);
    setError(null);
  };
  const problem = error && (
    <p role="alert" className="text-sm text-[var(--color-error)] [overflow-wrap:anywhere]">
      {error}
    </p>
  );

  return (
    <div className="space-y-4">
      <Section
        title="Variables d’environnement"
        empty={variables.length === 0 && "Aucune variable."}
        action={
          allowed && (
            <button type="button" onClick={() => setEditing("")} className={secondaryButton}>
              Ajouter un secret
            </button>
          )
        }
      >
        {variables.map((item) => (
          <li key={item.name} className={`${row} flex-wrap gap-y-2`}>
            <code className="min-w-0 text-[13px] [overflow-wrap:anywhere]">{item.name}</code>
            <span className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 text-[var(--color-text-muted)] [overflow-wrap:anywhere]">
              <Value item={item} />
              {allowed && savedSecretDate(item) && (
                <span className="flex gap-2">
                  <button type="button" onClick={() => setEditing(item.name)} className={secondaryButton}>
                    Remplacer<span className="sr-only"> {item.name}</span>
                  </button>
                  <button type="button" onClick={() => setRemoving(item.name)} className={dangerButton}>
                    Supprimer<span className="sr-only"> {item.name}</span>
                  </button>
                </span>
              )}
            </span>
          </li>
        ))}
      </Section>

      {changed && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <p>Enregistré. L’application l’utilisera après son prochain déploiement.</p>
          <button type="button" disabled={requesting} onClick={() => run("deploy")} className={primaryButton}>
            Déployer maintenant
          </button>
        </div>
      )}
      <OperationSummary {...summary} />

      <Dialog open={editing !== null} title={editing ? `Remplacer ${editing}` : "Ajouter un secret"} onClose={close}>
        <form onSubmit={save} autoComplete="off" className="mt-4 space-y-5">
          <p className="text-sm text-[var(--color-text-muted)]">
            La valeur est enregistrée dans le cluster. Elle ne sera plus jamais affichée.
          </p>
          {!editing && (
            <div>
              <label htmlFor="secret-variable" className="mb-2 block text-sm font-medium">
                Nom de la variable
              </label>
              <input
                id="secret-variable"
                name="variable"
                required
                pattern="[A-Za-z_][A-Za-z0-9_]*"
                maxLength={128}
                title="Lettres, chiffres et _, sans commencer par un chiffre"
                placeholder="API_KEY"
                spellCheck={false}
                className={`${field} font-mono`}
              />
            </div>
          )}
          <div>
            <label htmlFor="secret-value" className="mb-2 block text-sm font-medium">
              {editing ? "Nouvelle valeur" : "Valeur"}
            </label>
            <textarea
              id="secret-value"
              name="value"
              required
              rows={3}
              spellCheck={false}
              className={`${field} !h-auto py-2.5 font-mono [-webkit-text-security:disc]`}
            />
          </div>
          {problem}
          <div className="flex justify-end gap-3">
            <button type="button" onClick={close} className={secondaryButton}>
              Annuler
            </button>
            <button type="submit" disabled={busy} className={primaryButton}>
              Enregistrer
            </button>
          </div>
        </form>
      </Dialog>

      <Dialog open={removing !== null} title={`Supprimer ${removing ?? ""} ?`} onClose={close}>
        <p className="mt-3 text-sm text-[var(--color-text-muted)]">
          L’application garde cette valeur jusqu’à son prochain déploiement, qui l’effacera. Si ce secret a fuité,
          révoquez-le aussi chez son fournisseur.
        </p>
        <div className="mt-5 space-y-4">
          {problem}
          <div className="flex justify-end gap-3">
            <button type="button" onClick={close} className={secondaryButton}>
              Annuler
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => removing && send("DELETE", { variable: removing })}
              className={dangerButton}
            >
              Supprimer
            </button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
