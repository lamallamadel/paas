"use client";

import { useState } from "react";
import { appVariables, savedSecretDate } from "@/lib/app-variables";
import { formatDate } from "@/lib/operations";
import { useAccess } from "@/lib/use-access";
import type { AppInfo, EnvVar } from "@/lib/types";
import { saveSettings } from "@/lib/app-settings";
import { dangerButton, field, primaryButton, row, secondaryButton, Section } from "./detail";
import { Dialog } from "./dialog";

const REFUSALS: Record<number, string> = {
  400: "Ce nom ou cette valeur n’est pas accepté. Vérifiez aussi qu’un service connecté ne fournit pas déjà cette variable.",
  403: "Votre rôle ne permet pas de modifier les secrets.",
  409: "Déployez d’abord le projet : son espace n’existe pas encore dans le cluster.",
};

type Target = { name: string; secret: boolean; value?: string };

const dialogTitle = ({ name, secret }: Target) =>
  name ? `${secret ? "Remplacer" : "Modifier"} ${name}` : secret ? "Ajouter un secret" : "Ajouter une variable";

function Value({ item }: { item: EnvVar }) {
  const saved = savedSecretDate(item);
  if (saved) return `Secret, enregistré le ${formatDate(saved)}`;
  if (item.valueFrom) return `Secret ${item.valueFrom.secretKeyRef.name}, clé ${item.valueFrom.secretKeyRef.key}`;
  return item.value ? <code className="text-[13px]">{item.value}</code> : "Vide";
}

export function AppVariablesSection({ app, onSaved }: { app: AppInfo; onSaved: () => Promise<unknown> | void }) {
  const { can } = useAccess({ app: app.name });
  const allowed = can("secret");
  // The name of the variable to replace, or "" for a new one.
  const [editing, setEditing] = useState<Target | null>(null);
  const [removing, setRemoving] = useState<Target | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const variables = appVariables(app);
  const plain = new Set((app.env ?? []).filter((item) => !item.valueFrom).map((item) => item.name));

  /** Without a value, the variable is removed. */
  async function send(secret: boolean, variable: string, value?: string) {
    setBusy(true);
    setError(null);
    try {
      if (secret) {
        const response = await fetch(`/api/apps/${app.name}/secrets`, {
          method: value === undefined ? "DELETE" : "PUT",
          body: JSON.stringify({ variable, value }),
        });
        if (!response.ok) throw new Error(REFUSALS[response.status]);
      } else {
        await saveSettings(app.name, { variables: { [variable]: value ?? null } });
      }
      setEditing(null);
      setRemoving(null);
      await onSaved();
    } catch (err) {
      setError((err instanceof Error && err.message) || "La variable n’a pas pu être modifiée.");
    } finally {
      setBusy(false);
    }
  }

  function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (!editing) return;
    void send(editing.secret, editing.name || String(form.get("variable")).trim(), String(form.get("value")));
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
            <span className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setEditing({ name: "", secret: false })} className={secondaryButton}>
                Ajouter une variable
              </button>
              <button type="button" onClick={() => setEditing({ name: "", secret: true })} className={secondaryButton}>
                Ajouter un secret
              </button>
            </span>
          )
        }
      >
        {variables.map((item) => {
          const target = { name: item.name, secret: !plain.has(item.name), value: item.value };
          return (
          <li key={item.name} className={`${row} flex-wrap gap-y-2`}>
            <code className="min-w-0 text-[13px] [overflow-wrap:anywhere]">{item.name}</code>
            <span className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 text-[var(--color-text-muted)] [overflow-wrap:anywhere]">
              <Value item={item} />
              {allowed && (plain.has(item.name) || savedSecretDate(item)) && (
                <span className="flex gap-2">
                  <button type="button" onClick={() => setEditing(target)} className={secondaryButton}>
                    {target.secret ? "Remplacer" : "Modifier"}
                    <span className="sr-only"> {item.name}</span>
                  </button>
                  <button type="button" onClick={() => setRemoving(target)} className={dangerButton}>
                    Supprimer<span className="sr-only"> {item.name}</span>
                  </button>
                </span>
              )}
            </span>
          </li>
          );
        })}
      </Section>

      <Dialog open={editing !== null} title={editing ? dialogTitle(editing) : ""} onClose={close}>
        <form onSubmit={save} autoComplete="off" className="mt-4 space-y-5">
          <p className="text-sm text-[var(--color-text-muted)]">
            {editing?.secret
              ? "La valeur est enregistrée dans le cluster. Elle ne sera plus jamais affichée."
              : "La valeur reste visible dans le dashboard. Pour un mot de passe ou une clé, ajoutez plutôt un secret."}
          </p>
          {!editing?.name && (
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
              {editing?.name ? "Nouvelle valeur" : "Valeur"}
            </label>
            <textarea
              id="secret-value"
              name="value"
              required={editing?.secret}
              defaultValue={editing?.value}
              rows={3}
              spellCheck={false}
              className={`${field} !h-auto py-2.5 font-mono ${editing?.secret ? "[-webkit-text-security:disc]" : ""}`}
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

      <Dialog open={removing !== null} title={`Supprimer ${removing?.name ?? ""} ?`} onClose={close}>
        <p className="mt-3 text-sm text-[var(--color-text-muted)]">
          L’application garde cette valeur jusqu’à son prochain déploiement, qui l’effacera.
          {removing?.secret && " Si ce secret a fuité, révoquez-le aussi chez son fournisseur."}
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
              onClick={() => removing && send(removing.secret, removing.name)}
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
