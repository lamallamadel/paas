"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import { formatDate } from "@/lib/operations";
import { canPerformAction } from "@/lib/permissions";
import type { AppHook } from "@/lib/types";
import { usePolled } from "@/lib/use-polled";
import { dangerButton, panel, primaryButton, secondaryButton, sectionTitle } from "./detail";
import { Dialog } from "./dialog";

function Copyable({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <p className="mb-2 font-medium">{label}</p>
      <div className="flex items-center gap-3">
        <code className="min-w-0 flex-1 rounded-lg border border-[var(--color-border)] px-3 py-2.5 text-[13px] [overflow-wrap:anywhere]">
          {value}
        </code>
        <button
          type="button"
          className={secondaryButton}
          onClick={async () => {
            // Without HTTPS the browser has no clipboard: the text can still be selected.
            await navigator.clipboard?.writeText(value).then(() => setCopied(true), () => undefined);
          }}
        >
          {copied ? "Copié" : "Copier"}
          <span className="sr-only"> : {label}</span>
        </button>
      </div>
    </div>
  );
}

const script = (url: string) => `body='{"image":"registre/nom@sha256:…"}'
at=$(date +%s)
signature=$(printf '%s.%s' "$at" "$body" |
  openssl dgst -sha256 -hmac "$PAAS_HOOK_SECRET" | sed 's/^.* //')
curl --fail-with-body "${url}" \\
  -H "Content-Type: application/json" \\
  -H "X-Paas-Timestamp: $at" \\
  -H "X-Paas-Signature: sha256=$signature" \\
  -d "$body"`;

export function DeployHookSection({ appName }: { appName: string }) {
  const { data: session } = useSession();
  const api = `/api/apps/${appName}/hook`;
  const { data: hook, error: loadError, reload } = usePolled<AppHook>(
    api,
    "Le déploiement automatique n’a pas pu être chargé.",
    0
  );
  const [secret, setSecret] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"replace" | "remove" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const allowed = canPerformAction("hook", session?.roles);
  const url = typeof window === "undefined" ? "" : `${window.location.origin}/api/hooks/apps/${appName}`;

  async function change(method: "POST" | "DELETE") {
    setConfirm(null);
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(api, { method });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      if (data.secret) setSecret(data.secret);
      await reload();
    } catch (err) {
      setError((err instanceof Error && err.message) || "La modification a échoué.");
    } finally {
      setBusy(false);
    }
  }

  const push = hook?.accepts === "push";
  return (
    <section aria-label="Déploiement automatique" className={`overflow-hidden ${panel}`}>
      <h3 className={`border-b border-[var(--color-border)] px-4 py-3 ${sectionTitle}`}>Déploiement automatique</h3>
      <div className="space-y-4 p-4 text-sm">
        {!hook ? (
          <p className="text-[var(--color-text-muted)]">{loadError ?? "Chargement…"}</p>
        ) : (
          <>
            <p className="max-w-prose text-[var(--color-text-muted)]">
              {push
                ? "À chaque push GitHub sur la branche suivie, l’application est reconstruite puis déployée."
                : "Votre CI annonce une nouvelle image du même dépôt, qui est ensuite déployée."}
            </p>
            {hook.enabled && (
              <p className="[overflow-wrap:anywhere]">
                Activé par {hook.createdBy ?? "un inconnu"} le {formatDate(hook.createdAt)}.{" "}
                {hook.lastCallAt ? `Dernier appel : ${formatDate(hook.lastCallAt)}.` : "Aucun appel reçu."}
              </p>
            )}
            {allowed && (
              <div className="flex flex-wrap gap-3">
                {hook.enabled ? (
                  <>
                    <button type="button" disabled={busy} onClick={() => setConfirm("replace")} className={secondaryButton}>
                      Remplacer le secret
                    </button>
                    <button type="button" disabled={busy} onClick={() => setConfirm("remove")} className={dangerButton}>
                      Désactiver
                    </button>
                  </>
                ) : (
                  <button type="button" disabled={busy} onClick={() => change("POST")} className={primaryButton}>
                    Activer
                  </button>
                )}
              </div>
            )}
          </>
        )}
        {error && (
          <p role="alert" className="text-[var(--color-error)] [overflow-wrap:anywhere]">
            {error}
          </p>
        )}
      </div>

      <Dialog
        open={confirm !== null}
        title={confirm === "remove" ? "Désactiver le déploiement automatique ?" : "Remplacer le secret ?"}
        onClose={() => setConfirm(null)}
      >
        <p className="mt-3 text-sm text-[var(--color-text-muted)]">
          {confirm === "remove"
            ? "Les appels seront refusés. L’application continue de tourner."
            : "L’ancien secret cessera aussitôt de fonctionner. Il faudra saisir le nouveau là où il est utilisé."}
        </p>
        <div className="mt-5 flex justify-end gap-3">
          <button type="button" onClick={() => setConfirm(null)} className={secondaryButton}>
            Annuler
          </button>
          <button
            type="button"
            onClick={() => change(confirm === "remove" ? "DELETE" : "POST")}
            className={confirm === "remove" ? dangerButton : primaryButton}
          >
            {confirm === "remove" ? "Désactiver" : "Remplacer"}
          </button>
        </div>
      </Dialog>

      <Dialog open={secret !== null} title="Copiez ce secret maintenant" onClose={() => setSecret(null)}>
        <div className="mt-3 space-y-5 text-sm">
          <p className="text-[var(--color-text-muted)]">Il ne sera plus affiché. Quiconque l’a peut déployer cette application.</p>
          <Copyable label="Secret" value={secret ?? ""} />
          <Copyable label="Adresse" value={url} />
          {push ? (
            <p className="text-[var(--color-text-muted)]">
              Dans GitHub, ouvrez les réglages du dépôt, puis <strong>Webhooks</strong> et <strong>Add webhook</strong>.
              Collez l’adresse et le secret, choisissez le type <code>application/json</code> et le seul événement push.
            </p>
          ) : (
            <div>
              <p className="mb-2 text-[var(--color-text-muted)]">
                Dans votre CI, enregistrez le secret sous <code>PAAS_HOOK_SECRET</code>, puis lancez :
              </p>
              <pre tabIndex={0} className="overflow-x-auto rounded-lg border border-[var(--color-border)] p-3 text-[12px] leading-relaxed">
                {script(url)}
              </pre>
            </div>
          )}
          <div className="flex justify-end">
            <button type="button" onClick={() => setSecret(null)} className={primaryButton}>
              J’ai copié le secret
            </button>
          </div>
        </div>
      </Dialog>
    </section>
  );
}
