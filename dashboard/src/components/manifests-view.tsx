"use client";

import { useState } from "react";
import { usePolled } from "@/lib/use-polled";
import { field, secondaryButton } from "./detail";
import { ErrorPanel, LoadingPanel } from "./ui-state";

type Manifest = { name: string; content: string };

/** Kubernetes files generated from the contract of an app. */
export function ManifestsView({ appName }: { appName: string }) {
  const { data, error, reload } = usePolled<{ manifests?: Manifest[] }>(
    `/api/apps/${appName}/manifests`,
    "Les manifestes n’ont pas pu être générés.",
    0
  );
  const [selected, setSelected] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  if (!data) return error ? <ErrorPanel message={error} onRetry={reload} /> : <LoadingPanel />;

  const manifests = data.manifests ?? [];
  const current = manifests.find((item) => item.name === selected) ?? manifests[0];

  function download() {
    const url = URL.createObjectURL(new Blob([current.content], { type: "text/yaml;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = current.name;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function copy() {
    await navigator.clipboard.writeText(current.content);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[28px] font-semibold leading-tight">Manifestes</h1>
        <p className="mt-1.5 text-sm text-[var(--color-text-muted)]">
          Fichiers Kubernetes générés depuis le contrat, tels qu’ils seraient déployés maintenant.
        </p>
      </div>

      {!current ? (
        <p className="text-sm text-[var(--color-text-muted)]">Aucun fichier généré.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <label className="w-full max-w-md text-sm font-medium">
              <span className="mb-2 block">Fichier ({manifests.length})</span>
              <select
                value={current.name}
                onChange={(event) => {
                  setSelected(event.target.value);
                  setCopied(false);
                }}
                className={field}
              >
                {manifests.map((item) => (
                  <option key={item.name}>{item.name}</option>
                ))}
              </select>
            </label>
            <div className="flex gap-3">
              {/* Browsers only allow copying over HTTPS or on localhost. */}
              {window.isSecureContext && (
                <button type="button" onClick={copy} className={secondaryButton}>
                  {copied ? "Copié" : "Copier"}
                </button>
              )}
              <button type="button" onClick={download} className={secondaryButton}>
                Télécharger
              </button>
            </div>
          </div>
          <pre
            tabIndex={0}
            aria-label={current.name}
            className="overflow-x-auto rounded-[14px] border border-[var(--color-border)] bg-[var(--color-surface)] p-5 font-mono text-[13px] leading-relaxed focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]"
          >
            {current.content}
          </pre>
        </>
      )}
    </div>
  );
}
