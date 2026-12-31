"use client";

import { useState } from "react";
import type { ProjectMember } from "@/lib/control-plane-client";
import { forgetAccess, useAccess } from "@/lib/use-access";
import { usePolled } from "@/lib/use-polled";
import { dangerButton, field, primaryButton, secondaryButton } from "./detail";
import { Dialog } from "./dialog";
import { panel } from "./project-list";
import { ErrorPanel, LoadingPanel } from "./ui-state";

const ROLES = [
  { value: "reader", label: "Lecteur", description: "voit l’état du projet et de ses applications." },
  {
    value: "developer",
    label: "Développeur",
    description: "consulte aussi les logs, déploie, crée des applications, gère les secrets et les services.",
  },
  { value: "owner", label: "Propriétaire", description: "peut aussi supprimer, gérer les membres et lire le journal." },
];

const MESSAGES: Record<number, string> = {
  403: "Votre rôle ne permet pas de gérer les membres de ce projet.",
  404: "Aucun compte connu à ce nom. La personne doit s’être connectée une fois au dashboard.",
  409: "Un projet garde toujours un propriétaire. Nommez-en un autre d’abord.",
};

export function MembersView({ projectName }: { projectName: string }) {
  const { can } = useAccess({ project: projectName });
  const url = `/api/projects/${projectName}/members`;
  const { data, error: loadError, reload } = usePolled<{ members: ProjectMember[] }>(
    url,
    "Les membres n’ont pas pu être chargés.",
    0
  );
  const [login, setLogin] = useState("");
  const [role, setRole] = useState("developer");
  const [leaving, setLeaving] = useState<ProjectMember | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!data) return loadError ? <ErrorPanel message={loadError} onRetry={reload} /> : <LoadingPanel />;
  const manage = can("members:manage");

  async function change(method: "POST" | "DELETE", body: Record<string, string>): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        setError(MESSAGES[response.status] ?? "La modification a échoué.");
        return false;
      }
      forgetAccess();
      await reload();
      return true;
    } catch {
      setError("La modification a échoué.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-[28px] font-semibold leading-tight">Membres</h1>
        <p className="mt-1.5 max-w-prose text-sm text-[var(--color-text-muted)]">
          Les membres de ce projet. Les administrateurs et les auditeurs de la plateforme le voient aussi.
        </p>
      </div>

      {manage && (
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            if (await change("POST", { login, role })) setLogin("");
          }}
          className="grid max-w-3xl items-end gap-4 text-sm sm:grid-cols-[minmax(0,1fr)_12rem_auto]"
        >
          <label className="block font-medium">
            <span className="mb-2 block">Nom d’utilisateur</span>
            <input
              value={login}
              onChange={(event) => setLogin(event.target.value)}
              required
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              className={field}
            />
          </label>
          <label className="block font-medium">
            <span className="mb-2 block">Rôle</span>
            <RoleSelect label="Rôle" value={role} onChange={setRole} />
          </label>
          <button type="submit" disabled={busy || !login.trim()} className={primaryButton}>
            Ajouter
          </button>
        </form>
      )}

      {error && (
        <p role="alert" className="text-sm text-[var(--color-error)]">
          {error}
        </p>
      )}

      {data.members.length === 0 ? (
        <p className={`px-5 py-4 text-sm text-[var(--color-text-muted)] ${panel}`}>Ce projet n’a pas encore de membre.</p>
      ) : (
        <ul aria-label="Membres" className={`divide-y divide-[var(--color-border)] ${panel}`}>
          {data.members.map((member) => {
            const name = member.login ?? member.id;
            return (
              <li key={member.id} className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 text-sm">
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  <span className="block font-medium">{name}</span>
                  {member.name && <span className="block text-[var(--color-text-muted)]">{member.name}</span>}
                </span>
                {manage && member.login ? (
                  <span className="flex items-center gap-3">
                    <RoleSelect
                      label={`Rôle de ${name}`}
                      value={member.role}
                      disabled={busy}
                      onChange={(next) => change("POST", { login: name, role: next })}
                    />
                    <button type="button" disabled={busy} onClick={() => setLeaving(member)} className={secondaryButton}>
                      Retirer<span className="sr-only"> {name}</span>
                    </button>
                  </span>
                ) : (
                  <span>{ROLES.find((item) => item.value === member.role)?.label ?? member.role}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <dl className="max-w-prose space-y-2 text-sm">
        {ROLES.map((item) => (
          <div key={item.value}>
            <dt className="inline font-medium">{item.label}</dt>{" "}
            <dd className="inline text-[var(--color-text-muted)]">{item.description}</dd>
          </div>
        ))}
      </dl>

      <Dialog
        open={leaving !== null}
        title={`Retirer ${leaving?.login ?? leaving?.id} du projet ?`}
        onClose={() => setLeaving(null)}
      >
        <p className="mt-3 text-sm text-[var(--color-text-muted)]">
          Cette personne ne verra plus le projet ni ses applications. Les secrets qu’elle connaît restent valables.
        </p>
        <div className="mt-5 flex justify-end gap-3">
          <button type="button" onClick={() => setLeaving(null)} className={secondaryButton}>
            Annuler
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              if (!leaving) return;
              const { id } = leaving;
              setLeaving(null);
              await change("DELETE", { id });
            }}
            className={dangerButton}
          >
            Retirer
          </button>
        </div>
      </Dialog>
    </div>
  );
}

function RoleSelect({
  value,
  onChange,
  label,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
      className={field}
    >
      {ROLES.map((item) => (
        <option key={item.value} value={item.value}>
          {item.label}
        </option>
      ))}
    </select>
  );
}
