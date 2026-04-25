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
        throw new Error(data.error || "Theme preview failed");
      }

      setPreview(data as ThemePreviewPayload);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Theme preview failed");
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
    <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
      <div className="flex flex-col gap-3 border-b border-[var(--color-border)] px-4 py-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h3 className="text-sm font-medium">Keycloak Login Theme Preview</h3>
          <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
            Local static preview from the project contract. No Keycloak mutation is performed.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={selectedApp}
            onChange={(event) => setSelectedApp(event.target.value)}
            className="rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-1.5 text-xs"
          >
            <option value="">Realm fallback</option>
            {apps.map((app) => (
              <option key={app} value={app}>
                {app}
              </option>
            ))}
          </select>
          <button
            onClick={loadPreview}
            disabled={loading}
            className="rounded-md border border-[var(--color-border)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--color-bg)] disabled:opacity-50"
          >
            {loading ? "Previewing..." : "Refresh"}
          </button>
        </div>
      </div>

      <div className="grid gap-0 lg:grid-cols-[minmax(0,1fr)_320px]">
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

              <h4 className="text-xl font-semibold">Sign in to your account</h4>
              <p className="mt-1 text-sm text-slate-500">
                {preview?.clientTheme.login
                  ? `Client login theme: ${preview.clientTheme.login}`
                  : `Realm login theme: ${preview?.realmTheme.login || preview?.themeName || "default"}`}
              </p>
            </div>

            <div className="space-y-3">
              <label className="block text-xs font-medium text-slate-600">
                Username or email
                <input
                  disabled
                  placeholder="user@example.com"
                  className="mt-1 w-full rounded-md border border-slate-300 bg-slate-50 px-3 py-2 text-sm"
                />
              </label>

              <label className="block text-xs font-medium text-slate-600">
                Password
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
                Sign In
              </button>

              <div className="flex justify-between text-xs">
                <span style={{ color: accent }}>Forgot password?</span>
                <span style={{ color: accent }}>Register</span>
              </div>
            </div>
          </div>
        </div>

        <div className="border-t border-[var(--color-border)] p-4 lg:border-l lg:border-t-0">
          {error && (
            <div className="mb-3 rounded-md border border-red-500/30 bg-red-500/5 px-3 py-2 text-xs text-red-300">
              {error}
            </div>
          )}

          <div className="space-y-3 text-xs">
            <MetaRow label="Project" value={preview?.project || projectName} />
            <MetaRow label="Selected app" value={selectedApp || "Realm fallback"} />
            <MetaRow label="Effective theme" value={preview?.themeName || "—"} />
            <MetaRow label="Realm login" value={preview?.realmTheme.login || "—"} />
            <MetaRow label="Client login" value={preview?.clientTheme.login || "—"} />
            <MetaRow label="Primary" value={preview?.palette.primary || "—"} />
            <MetaRow label="Accent" value={preview?.palette.accent || "—"} />
            <MetaRow label="Logo" value={preview?.assets.logo?.path || "—"} />
            <MetaRow label="Source type" value={preview?.source.type || "—"} />
            <MetaRow label="Source path" value={preview?.source.path || "—"} />
          </div>

          {preview?.warnings.length ? (
            <div className="mt-4 rounded-md border border-amber-500/30 bg-amber-500/5 px-3 py-2">
              <p className="text-xs font-medium text-amber-300">Warnings</p>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-amber-200">
                {preview.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </div>
          ) : null}

          <p className="mt-4 text-xs text-[var(--color-text-faint)]">
            This preview simulates the Keycloak login surface from sanitized contract values.
            It does not execute FreeMarker, JavaScript, or uploaded theme code.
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
