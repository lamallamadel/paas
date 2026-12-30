"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { buildConnection, CUSTOM, VALUE_LABELS, type ConnectionRow } from "@/lib/service-connections";
import { serviceLabel } from "@/lib/services";
import type { ServiceConnection } from "@/lib/types";
import { creationOptions, HOSTED } from "./add-service-button";
import { field, primaryButton, secondaryButton } from "./detail";
import { Dialog } from "./dialog";

export type ConnectRequest = {
  service: string;
  /** Set when the project does not have the service yet. */
  create?: { mode: string; options: string[] };
  variables: Record<string, string>;
  values: Record<string, string>;
};

function rowsOf(item: ServiceConnection | undefined): ConnectionRow[] {
  const variables = item?.connected ? item.variables : item?.proposal;
  return (variables ?? []).map(({ name, value }) => ({ name, value, text: "" }));
}

/** Give it a new `key` to open it on another service. */
export function ConnectServiceDialog({
  open,
  services,
  initial,
  canCreate,
  onClose,
  onSubmit,
}: {
  open: boolean;
  services: ServiceConnection[];
  initial: string;
  canCreate: boolean;
  onClose: () => void;
  onSubmit: (request: ConnectRequest) => void;
}) {
  const find = (name: string) => services.find((item) => item.service === name);
  const [service, setService] = useState(initial);
  const [rows, setRows] = useState<ConnectionRow[]>(() => rowsOf(find(initial)));
  const [error, setError] = useState<string | null>(null);

  const item = find(service);
  const editing = Boolean(item?.connected);
  const choices = services.filter((other) => !other.connected && (other.available || canCreate));
  // Values that the app already has stay the same when nothing is typed.
  const known = [
    ...(item?.hints ?? []).filter((hint) => hint.provided).map((hint) => hint.variable),
    ...(editing ? item!.variables.filter((variable) => variable.value === CUSTOM).map((variable) => variable.name) : []),
  ];

  function choose(next: string) {
    setService(next);
    setRows(rowsOf(find(next)));
    setError(null);
  }

  function change(index: number, changes: Partial<ConnectionRow>) {
    setRows(rows.map((row, i) => (i === index ? { ...row, ...changes } : row)));
    setError(null);
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!item) return;
    const connection = buildConnection(rows, known);
    if ("error" in connection) {
      setError(connection.error);
      return;
    }
    onSubmit({ service, ...connection, ...(!item.available && { create: creationOptions(service) }) });
  }

  return (
    <Dialog
      open={open}
      title={editing ? `Modifier ${serviceLabel(service)}` : "Connecter un service"}
      onClose={onClose}
    >
      <form onSubmit={submit} className="mt-5 space-y-5">
        {!editing && (
          <div>
            <label htmlFor="connect-service" className="mb-2 block text-sm font-medium">
              Service
            </label>
            <select
              id="connect-service"
              required
              value={service}
              onChange={(event) => choose(event.target.value)}
              className={field}
            >
              <option value="" disabled>
                Choisissez un service
              </option>
              {choices.map((choice) => (
                <option key={choice.service} value={choice.service}>
                  {serviceLabel(choice.service)}
                  {!choice.available && " (à ajouter au projet)"}
                </option>
              ))}
            </select>
            {item && !item.available && (
              <p className="mt-2 text-sm text-[var(--color-text-muted)]">
                {HOSTED[service] ?? "Le projet recevra sa propre instance, de petite taille, avec son stockage."}
              </p>
            )}
          </div>
        )}

        {item && (
          <fieldset>
            <legend className="text-sm font-medium">Variables attendues par l’application</legend>
            <p className="mt-1 text-sm text-[var(--color-text-muted)]">
              Donnez les noms que son code lit, et ce que chacun doit contenir.
            </p>
            <ul className="mt-3 space-y-3">
              {rows.map((row, index) => (
                <li key={index} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2.75rem] gap-2">
                  <input
                    aria-label={`Nom de la variable ${index + 1}`}
                    value={row.name}
                    onChange={(event) => change(index, { name: event.target.value })}
                    spellCheck={false}
                    autoComplete="off"
                    className={`${field} font-mono !text-[13px]`}
                  />
                  <select
                    aria-label={`Contenu de ${row.name || `la variable ${index + 1}`}`}
                    value={row.value}
                    onChange={(event) => change(index, { value: event.target.value })}
                    className={field}
                  >
                    {[...item.values, CUSTOM].map((value) => (
                      <option key={value} value={value}>
                        {VALUE_LABELS[value] ?? value}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    aria-label={`Retirer ${row.name || `la variable ${index + 1}`}`}
                    onClick={() => setRows(rows.filter((_, i) => i !== index))}
                    className="flex h-11 cursor-pointer items-center justify-center rounded-lg text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
                  >
                    <X aria-hidden="true" size={16} />
                  </button>
                  {row.value === CUSTOM && (
                    <input
                      aria-label={`Valeur de ${row.name || `la variable ${index + 1}`}`}
                      value={row.text}
                      onChange={(event) => change(index, { text: event.target.value })}
                      placeholder={known.includes(row.name.trim()) ? "Valeur inchangée" : "Valeur"}
                      autoComplete="off"
                      className={`${field} col-span-2`}
                    />
                  )}
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => setRows([...rows, { name: "", value: item.values[0], text: "" }])}
              className="mt-3 inline-flex min-h-6 cursor-pointer items-center gap-1.5 text-sm text-[var(--color-primary)] hover:underline"
            >
              <Plus aria-hidden="true" size={14} />
              Ajouter une variable
            </button>
            {rows.some((row) => row.value === CUSTOM) && (
              <p className="mt-3 text-sm">
                Une valeur saisie à la main est visible dans le contrat : n’y mettez pas de mot de passe.
              </p>
            )}
          </fieldset>
        )}

        {error && (
          <p role="alert" className="text-sm text-[var(--color-error)]">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-3">
          <button type="button" onClick={onClose} className={secondaryButton}>
            Annuler
          </button>
          <button type="submit" disabled={!item} className={primaryButton}>
            {editing ? "Enregistrer" : item && !item.available ? "Ajouter et connecter" : "Connecter"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
