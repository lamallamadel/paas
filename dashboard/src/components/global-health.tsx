"use client";

import { PLATFORM_MODULES, summarizePlatform, type PlatformStatus } from "@/lib/platform";
import { computePriority } from "@/lib/priority-engine";
import type { PlatformState } from "@/lib/use-platform";
import { OperatorInsights, type Deployment } from "./operator-insights";

const TONES: Record<PlatformStatus, { panel: string; label: string }> = {
  ok: { panel: "border-emerald-500/30 text-emerald-300", label: "Tout va bien" },
  warn: { panel: "border-amber-500/30 text-amber-300", label: "Dégradé" },
  error: { panel: "border-red-500/30 text-red-300", label: "Critique" },
  unknown: { panel: "border-[var(--color-border)] text-[var(--color-text-muted)]", label: "Inconnu" },
};

export function GlobalHealth({
  modules: state,
  busy,
  onRestart,
}: {
  modules: PlatformState;
  busy: boolean;
  onRestart?: (deployment: Deployment) => void;
}) {
  const modules = PLATFORM_MODULES.flatMap(({ name, label }) => {
    const loaded = state[name];
    return loaded ? [{ name, label, ...loaded }] : [];
  });
  const loading = modules.length < PLATFORM_MODULES.length;
  const count = (status: PlatformStatus) => modules.filter((module) => module.status === status).length;
  const worst = modules.length > 0 ? computePriority(modules)[0].status : "unknown";
  const tone = TONES[worst];

  return (
    <div className={`rounded-2xl border ${tone.panel} bg-[var(--color-surface)] p-5 shadow-[var(--shadow-sm)]`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Santé de la plateforme</h2>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]" aria-live="polite">
            {loading ? "Vérification des composants…" : summarizePlatform(modules.map(({ status }) => status)).title}
          </p>
        </div>
        <span className="rounded-full border border-current/20 bg-black/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.16em]">
          {loading ? "Vérification" : tone.label}
        </span>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric label="En ligne" value={count("ok")} tone="border-emerald-500/20 bg-emerald-500/6" />
        <Metric label="Dégradés" value={count("warn")} tone="border-amber-500/20 bg-amber-500/8" />
        <Metric label="En panne" value={count("error")} tone="border-red-500/20 bg-red-500/8" />
        <Metric label="Inconnus" value={count("unknown")} tone="border-[var(--color-border)] bg-[var(--color-bg)]" />
      </div>

      <div className="mt-6">
        <OperatorInsights modules={modules} busy={busy} onRestart={onRestart} />
      </div>
    </div>
  );
}

function Metric({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className={`rounded-xl border p-4 ${tone}`}>
      <div className="text-ui-label">{label}</div>
      <div className="text-ui-metric mt-2 text-2xl font-semibold text-[var(--color-text)]">{value}</div>
    </div>
  );
}
