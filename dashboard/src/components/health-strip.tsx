"use client";

import { moduleStatusLabel, PLATFORM_MODULES, type PlatformModuleName, type PlatformStatus } from "@/lib/platform";
import { usePlatform } from "@/lib/use-platform";
import { StatusText, type StatusTone } from "./status-text";

const TONES: Record<PlatformStatus, StatusTone> = { ok: "ok", warn: "attention", error: "error", unknown: "unknown" };

export function PlatformStatusText({ name, status }: { name: PlatformModuleName; status?: PlatformStatus }) {
  if (!status) return <StatusText tone="unknown">Vérification…</StatusText>;
  return <StatusText tone={TONES[status]}>{moduleStatusLabel(name, status)}</StatusText>;
}

export function HealthStrip() {
  const { modules } = usePlatform();
  return (
    <ul className="divide-y divide-[var(--color-border)]">
      {PLATFORM_MODULES.map(({ name, label }) => (
        <li key={name} className="flex items-center justify-between gap-4 py-3">
          <span className="text-sm">{label}</span>
          <PlatformStatusText name={name} status={modules[name]?.status} />
        </li>
      ))}
    </ul>
  );
}
