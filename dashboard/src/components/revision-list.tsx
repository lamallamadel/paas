"use client";

import { useState } from "react";
import { formatDate } from "@/lib/operations";
import type { AppRevision } from "@/lib/types";
import { dangerButton, panel, secondaryButton, sectionTitle } from "./detail";
import { Dialog } from "./dialog";

/** The digest is what makes an image unique, but it hides the tag that people know. */
const readableImage = (image: string) => image.replace(/@sha256:([0-9a-f]{12})[0-9a-f]+$/, " · $1");

export function RevisionList({
  revisions,
  error,
  busy,
  onRestore,
}: {
  revisions?: AppRevision[];
  error: string | null;
  busy: boolean;
  /** Left out when the user may not deploy. */
  onRestore?: (revision: number) => void;
}) {
  const [asked, setAsked] = useState<AppRevision | null>(null);
  const empty = !revisions
    ? (error ?? "Chargement des versions…")
    : revisions.length === 0 && "Aucune version enregistrée. Le prochain déploiement réussi sera la première.";

  return (
    <>
      <section aria-labelledby="revisions" className={`overflow-hidden ${panel}`}>
        <h2 id="revisions" className={`border-b border-[var(--color-border)] px-4 py-3 ${sectionTitle}`}>
          Versions déployées
        </h2>
        {empty && <p className="p-4 text-sm text-[var(--color-text-muted)]">{empty}</p>}
        <ul className="divide-y divide-[var(--color-border)]">
        {revisions?.map((item, index) => (
          <li key={item.revision} className="flex flex-wrap items-center gap-4 px-4 py-3 text-sm">
            <div className="min-w-0 flex-1 basis-64">
              <div className="font-medium">
                Version {item.revision}
                {index === 0 && (
                  <span className="ml-2 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-300">
                    dernière réussie
                  </span>
                )}
              </div>
              <code className="font-mono text-xs [overflow-wrap:anywhere]">{readableImage(item.image)}</code>
              <div className="mt-0.5 text-[13px] text-[var(--color-text-muted)]">
                {[
                  formatDate(item.createdAt),
                  item.actor,
                  item.restoredFrom && `retour à la version ${item.restoredFrom}`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </div>
            </div>
            {onRestore && (
              <button type="button" disabled={busy} onClick={() => setAsked(item)} className={secondaryButton}>
                Rétablir
                <span className="sr-only"> la version {item.revision}</span>
              </button>
            )}
          </li>
        ))}
        </ul>
      </section>

      <Dialog open={asked !== null} title={`Rétablir la version ${asked?.revision} ?`} onClose={() => setAsked(null)}>
        <div className="mt-3 space-y-3 text-sm text-[var(--color-text-muted)]">
          <p>
            L’image et la configuration de cette version remplacent celles du contrat actuel, puis l’application est
            redéployée.
          </p>
          <p>
            <strong className="font-semibold text-[var(--color-text)]">Les données ne changent pas.</strong> Si une
            version plus récente a modifié la structure de la base, l’ancienne peut ne plus fonctionner.
          </p>
        </div>
        <div className="mt-6 flex justify-end gap-3">
          <button type="button" onClick={() => setAsked(null)} className={secondaryButton}>
            Annuler
          </button>
          <button
            type="button"
            onClick={() => {
              if (asked) onRestore?.(asked.revision);
              setAsked(null);
            }}
            className={dangerButton}
          >
            Rétablir
          </button>
        </div>
      </Dialog>
    </>
  );
}
