"use client";

import Image from "next/image";
import { useCallback, useEffect, useState } from "react";

interface ThemePreviewPayload {
  project: string;
  appName?: string | null;
  themeName: string;
  realmTheme: {
    login?: string | null;
    account?: string | null;
    email?: string | null;
  };
  clientTheme: {
    login?: string | null;
  };
  palette: {
    primary: string;
    accent: string;
  };
  assets: {
    logo?: {
      path: string;
      dataUrl: string;
    } | null;
    favicon?: {
      path: string;
      dataUrl: string;
    } | null;
  };
  source: {
    type?: string | null;
    path?: string | null;
  };
  warnings: string[];
}

export function KeycloakThemePreview({
  projectName,
  apps,
}: {
  projectName: string;
  apps: string[];
}) {
  const [selectedApp, setSelectedApp] = useState("");
  const [preview, setPreview] = useState<ThemePreviewPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const loadPreview = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const res = await fetch(`/api/projects/${projectName}/themes/preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appName: selectedApp || undefined }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || "L’aperçu n’a pas pu être chargé.");
      }

      setPreview(data as ThemePreviewPayload);
    } catch (err) {
      setError(err instanceof Error ? err.message : "L’aperçu n’a pas pu être chargé.");
    } finally {
      setLoading(false);
    }
  }, [projectName, selectedApp]);

  useEffect(() => {
    loadPreview();
  }, [loadPreview]);

  const primary = preview?.palette.primary || "#1f2937";
  const accent = preview?.palette.accent || "#2563eb";

  return (
    <div className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-sm)]">
      <div className="flex flex-col gap-3 border-b border-[var(--color-border)] px-4 py-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 className="text-sm font-medium">Aperçu de la page de connexion</h2>
          <p className="mt-0.5 text-sm text-[var(--color-text-muted)]">
            D’après le contrat du projet. Keycloak n’est pas modifié.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="Application"
            value={selectedApp}
            onChange={(event) => setSelectedApp(event.target.value)}
            className="h-11 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-3 text-sm"
          >
            <option value="">Thème du realm</option>
            {apps.map((app) => (
              <option key={app} value={app}>
                {app}
              </option>
            ))}
          </select>
          <button
            onClick={loadPreview}
            disabled={loading}
            className="h-11 cursor-pointer rounded-lg border border-[var(--color-border)] px-4 text-sm font-medium hover:bg-[var(--color-surface-hover)] disabled:opacity-60"
          >
            {loading ? "Chargement…" : "Actualiser"}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-0 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div
          className="min-h-[460px] p-6"
          style={{
            background: `linear-gradient(135deg, ${primary}, #0f172a 70%)`,
          }}
        >
          <div className="mx-auto max-w-md rounded-2xl bg-white p-8 text-slate-900 shadow-2xl">
            <div className="mb-6 text-center">
              {preview?.assets.logo?.dataUrl ? (
                <Image
                  src={preview.assets.logo.dataUrl}
                  alt={`${preview.project} logo`}
                  width={220}
                  height={64}
                  unoptimized
                  className="mx-auto mb-4 max-h-16 max-w-[220px] object-contain"
                />
              ) : (
                <div
                  className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl text-xl font-bold text-white"
                  style={{ backgroundColor: accent }}
                >
                  {(preview?.project || projectName).slice(0, 2).toUpperCase()}
                </div>
              )}

              <h4 className="text-xl font-semibold">Se connecter</h4>
              <p className="mt-1 text-sm text-slate-500">
                {preview?.clientTheme.login
                  ? `Thème de l’application : ${preview.clientTheme.login}`
                  : `Thème du realm : ${preview?.realmTheme.login || preview?.themeName || "default"}`}
              </p>
            </div>

            <div className="space-y-3">
              <label className="block text-xs font-medium text-slate-600">
                Identifiant ou e-mail
                <input
                  disabled
                  placeholder="nom@exemple.fr"
                  className="mt-1 w-full rounded-md border border-slate-300 bg-slate-50 px-3 py-2 text-sm"
                />
              </label>

              <label className="block text-xs font-medium text-slate-600">
                Mot de passe
                <input
                  disabled
                  type="password"
                  placeholder="••••••••"
                  className="mt-1 w-full rounded-md border border-slate-300 bg-slate-50 px-3 py-2 text-sm"
                />
              </label>

              <button
                disabled
                className="w-full rounded-md px-3 py-2 text-sm font-semibold text-white"
                style={{ backgroundColor: accent }}
              >
                Se connecter
              </button>

              <div className="flex justify-between text-xs">
                <span style={{ color: accent }}>Mot de passe oublié ?</span>
                <span style={{ color: accent }}>Créer un compte</span>
              </div>
            </div>
          </div>
        </div>

        <div className="border-t border-[var(--color-border)] p-4 lg:border-l lg:border-t-0">
          {error && (
            <div className="mb-3 rounded-md border border-[var(--color-error)] px-3 py-2 text-sm">
              {error}
            </div>
          )}

          <div className="space-y-3 text-sm">
            <MetaRow label="Projet" value={preview?.project || projectName} />
            <MetaRow label="Application" value={selectedApp || "Aucune"} />
            <MetaRow label="Thème appliqué" value={preview?.themeName || "—"} />
            <MetaRow label="Thème du realm" value={preview?.realmTheme.login || "—"} />
            <MetaRow label="Thème de l’application" value={preview?.clientTheme.login || "—"} />
            <MetaRow label="Couleur principale" value={preview?.palette.primary || "—"} />
            <MetaRow label="Couleur d’accent" value={preview?.palette.accent || "—"} />
            <MetaRow label="Logo" value={preview?.assets.logo?.path || "—"} />
            <MetaRow label="Type de source" value={preview?.source.type || "—"} />
            <MetaRow label="Source" value={preview?.source.path || "—"} />
          </div>

          {preview?.warnings.length ? (
            <div className="mt-4 rounded-md border border-[var(--color-border)] px-3 py-2">
              <p className="text-sm font-medium">À vérifier</p>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-sm">
                {preview.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </div>
          ) : null}

          <p className="mt-4 text-sm text-[var(--color-text-muted)]">
            Cet aperçu imite la page de Keycloak à partir des valeurs du contrat.
            Il n’exécute pas le code du thème.
          </p>
        </div>
      </div>
    </div>
  );
}

function MetaRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-[var(--color-border)] pb-1 last:border-b-0">
      <span className="text-[var(--color-text-muted)]">{label}</span>
      <span className="max-w-[190px] truncate text-right font-mono text-[var(--color-text)]">
        {value}
      </span>
    </div>
  );
}
