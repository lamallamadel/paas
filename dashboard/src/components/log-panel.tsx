"use client";

import { useState } from "react";
import { LogExplorer } from "./log-explorer";
import { LogViewer } from "./log-viewer";

const VIEWS = [
  { value: "live", label: "En direct" },
  { value: "previous", label: "Avant le dernier redémarrage" },
  { value: "history", label: "Historique" },
] as const;

export function LogPanel({ appName }: { appName: string }) {
  const [view, setView] = useState<(typeof VIEWS)[number]["value"]>("live");

  return (
    <div className="space-y-6">
      <h1 className="text-[28px] font-semibold leading-tight">Logs</h1>
      <div role="group" aria-label="Logs à afficher" className="flex flex-wrap gap-2">
        {VIEWS.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            aria-pressed={view === value}
            onClick={() => setView(value)}
            className={`min-h-11 cursor-pointer rounded-lg border px-4 text-sm font-medium transition-colors ${
              view === value
                ? "border-[var(--color-primary)] bg-[var(--color-primary-highlight)]"
                : "border-[var(--color-border)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {view === "history" ? (
        <LogExplorer appName={appName} />
      ) : (
        <LogViewer key={view} appName={appName} previous={view === "previous"} />
      )}
    </div>
  );
}
