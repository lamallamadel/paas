"use client";

import { useEffect, useRef } from "react";

interface BuildOutputPanelProps {
  output: string | null;
  buildStatus: string;
}

export function BuildOutputPanel({ output, buildStatus }: BuildOutputPanelProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [output]);

  if (!output) {
    return (
      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-8 text-center">
        <p className="text-sm text-[var(--color-text-muted)]">
          {buildStatus === "running"
            ? "Construction en cours…"
            : "Aucune sortie pour le moment. Elle s’affichera ici après un déploiement lancé depuis ce navigateur."}
        </p>
        {buildStatus === "running" && (
          <div className="mt-3 inline-block w-4 h-4 border-2 border-amber-400 border-t-transparent rounded-full animate-spin" />
        )}
      </div>
    );
  }

  const lines = output.split("\n").filter(Boolean);

  return (
    <div
      ref={scrollRef}
      className="rounded-lg border border-[var(--color-border)] bg-[#0d1117] overflow-auto max-h-[500px]"
    >
      <div className="p-4 font-mono text-xs leading-relaxed">
        {lines.map((line, i) => (
          <div key={i} className="flex gap-3 hover:bg-white/5 px-1 -mx-1 rounded">
            <span className="text-[var(--color-text-muted)]/40 select-none shrink-0 tabular-nums">
              {String(i + 1).padStart(3)}
            </span>
            <span className={
              line.includes("ERROR") || line.includes("error") || line.includes("FAIL")
                ? "text-red-400"
                : line.includes("✓") || line.includes("success") || line.includes("complete")
                  ? "text-emerald-400"
                  : line.includes("WARN") || line.includes("warn")
                    ? "text-amber-400"
                    : "text-gray-300"
            }>
              {line}
            </span>
          </div>
        ))}
        {buildStatus === "running" && (
          <div className="flex items-center gap-2 mt-2 text-amber-400">
            <div className="w-3 h-3 border-2 border-amber-400 border-t-transparent rounded-full animate-spin" />
            <span>Construction en cours…</span>
          </div>
        )}
      </div>
    </div>
  );
}
