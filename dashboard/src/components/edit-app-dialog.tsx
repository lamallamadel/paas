"use client";

import { useState } from "react";
import { saveSettings, settingsChanges } from "@/lib/app-settings";
import type { AppInfo } from "@/lib/types";
import { field, primaryButton, secondaryButton } from "./detail";
import { Dialog } from "./dialog";

const label = "mb-2 block text-sm font-medium";
const help = "mt-2 text-sm text-[var(--color-text-muted)]";

export function EditAppDialog({ app, open, onClose, onSaved }: {
  app: AppInfo;
  open: boolean;
  onClose: () => void;
  onSaved: () => Promise<unknown> | void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const volume = Boolean(app.pvcMounts?.length);

  function close() {
    setError(null);
    onClose();
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => form.get(name) as string | null;
    const changes = settingsChanges(app, {
      image: text("image"),
      replicas: text("replicas") ?? String(app.replicas ?? 1),
      host: text("host"),
    });
    if (Object.keys(changes).length === 0) return close();
    setBusy(true);
    setError(null);
    try {
      await saveSettings(app.name, changes);
      close();
      await onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} title={`Modifier ${app.name}`} onClose={close}>
      <form onSubmit={save} autoComplete="off" className="mt-4 space-y-5">
        <div>
          <label htmlFor="edit-image" className={label}>Image</label>
          {/* A field that is disabled is not sent. */}
          <input id="edit-image" name="image" required disabled={app.built} defaultValue={app.image} maxLength={500}
            spellCheck={false} autoCapitalize="none" className={`${field} font-mono text-[13px] disabled:opacity-60`} />
          {app.built && <p className={help}>Construite depuis le dépôt de l’application.</p>}
        </div>
        <div>
          <label htmlFor="edit-replicas" className={label}>Instances</label>
          <input id="edit-replicas" name="replicas" type="number" required min={1} max={10} step={1} disabled={volume}
            defaultValue={app.replicas ?? 1} className={`${field} !w-28 disabled:opacity-60`} />
          <p className={help}>
            {volume ? "Une seule instance : cette application a un volume." : "De 1 à 10. Chaque instance consomme les ressources prévues."}
          </p>
        </div>
        {app.ingress && (
          <div>
            <label htmlFor="edit-host" className={label}>Adresse</label>
            <input id="edit-host" name="host" required defaultValue={app.ingress.host} maxLength={253} inputMode="url"
              spellCheck={false} autoCapitalize="none" className={field} />
            <p className={help}>
              L’adresse actuelle ne répondra plus après le déploiement. Pour votre propre domaine, créez d’abord chez son
              fournisseur un enregistrement DNS de type CNAME vers{" "}
              <code className="[overflow-wrap:anywhere]">{typeof window === "undefined" ? "" : window.location.hostname}</code>.
            </p>
          </div>
        )}
        {error && <p role="alert" className="text-sm text-[var(--color-error)]">{error}</p>}
        <div className="flex justify-end gap-3">
          <button type="button" onClick={close} className={secondaryButton}>Annuler</button>
          <button type="submit" disabled={busy} className={primaryButton}>Enregistrer</button>
        </div>
      </form>
    </Dialog>
  );
}
