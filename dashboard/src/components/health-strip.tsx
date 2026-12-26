"use client";

import { PLATFORM_MODULES, type PlatformStatus } from "@/lib/platform";
import { usePlatform } from "@/lib/use-platform";
import { StatusText, type StatusTone } from "./status-text";

const DISPLAY: Record<PlatformStatus, { tone: StatusTone; label: string }> = {
  ok: { tone: "ok", label: "En ligne" },
  warn: { tone: "attention", label: "Dégradé" },
  error: { tone: "error", label: "Indisponible" },
  unknown: { tone: "unknown", label: "Inconnu" },
};

export function PlatformStatusText({ status }: { status?: PlatformStatus }) {
  if (!status) return <StatusText tone="unknown">Vérification…</StatusText>;
  return <StatusText tone={DISPLAY[status].tone}>{DISPLAY[status].label}</StatusText>;
}

export function HealthStrip() {
  const { modules } = usePlatform();
  return (
    <ul className="divide-y divide-[var(--color-border)]">
      {PLATFORM_MODULES.map(({ name, label }) => (
        <li key={name} className="flex items-center justify-between gap-4 py-3">
          <span className="text-sm">{label}</span>
          <PlatformStatusText status={modules[name]?.status} />
        </li>
      ))}
    </ul>
  );
}
