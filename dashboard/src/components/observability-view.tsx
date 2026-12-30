"use client";

import { useState } from "react";
import { formatQuantity, parseQuantity, recentFirst, type Metric, type Point } from "@/lib/diagnostics";
import { readableWarning } from "@/lib/project-health";
import { METRICS_TIME_RANGES } from "@/lib/time-ranges";
import type { AppEvent, AppHealthPayload, AppMetricsPayload } from "@/lib/types";
import { usePolled } from "@/lib/use-polled";
import { panel, Warnings } from "./detail";
import { LogExplorer } from "./log-explorer";
import { MetricsChart } from "./metrics-chart";
import { ResourceBars } from "./resource-bars";
import { ErrorPanel, LoadingPanel } from "./ui-state";

type Series = { range: string; series: Array<{ metric: string; values: [number, string][] }>; warnings?: string[] };

const CHARTS: Array<{ metric: Metric; title: string }> = [
  { metric: "cpu", title: "CPU" },
  { metric: "memory", title: "Mémoire" },
];

const eventTime = new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "medium" });

export function ObservabilityView({ appName }: { appName: string }) {
  const [range, setRange] = useState("1h");
  const base = `/api/apps/${appName}`;
  const { data: metrics, error, reload } = usePolled<AppMetricsPayload>(
    `${base}/metrics`,
    "Les mesures n’ont pas pu être chargées.",
    15_000
  );
  const { data: health } = usePolled<AppHealthPayload>(`${base}/health`, "", 15_000);
  const { data: events } = usePolled<{ events?: AppEvent[] }>(`${base}/events`, "", 15_000);
  const { data: history, error: historyError } = usePolled<Series>(
    `${base}/metrics-series?range=${range}&metrics=cpu,memory`,
    "L’historique n’a pas pu être chargé.",
    60_000
  );

  if (!metrics) return error ? <ErrorPanel message={error} onRetry={reload} /> : <LoadingPanel message="Lecture des mesures…" />;

  const warnings = [...metrics.warnings, ...(health?.warnings ?? [])].map((text) =>
    text.startsWith("kubectl top") ? "La consommation actuelle n’est pas disponible." : readableWarning(text)
  );
  if (error) warnings.push("La dernière actualisation a échoué : ces informations peuvent être périmées.");

  return (
    <div className="space-y-6">
      <Warnings items={warnings} />
      <MetricsCards metrics={metrics} />

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-ui-section">Historique</h3>
          <div className="flex gap-1 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-1 shadow-[var(--shadow-sm)]">
            {METRICS_TIME_RANGES.map((r) => (
              <button
                key={r}
                type="button"
                aria-pressed={range === r}
                onClick={() => setRange(r)}
                className={`cursor-pointer rounded-lg px-2.5 py-1 text-xs transition-colors ${
                  range === r
                    ? "bg-[var(--color-accent)] text-white"
                    : "text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
                }`}
              >
                {r.replace("d", " j").replace("h", " h")}
              </button>
            ))}
          </div>
        </div>
        <div className={`grid gap-4 transition-opacity xl:grid-cols-2 ${history && history.range !== range ? "opacity-60" : ""}`}>
          {CHARTS.map(({ metric, title }) => {
            const points = toPoints(history, metric);
            return points.length > 1 ? (
              <MetricsChart key={metric} metric={metric} title={title} points={points} limit={totalLimit(metrics, metric)} />
            ) : (
              <div key={metric} className={`p-8 text-center text-sm ${panel}`}>
                <div className="font-medium">{title}</div>
                <p className="mt-1 text-[var(--color-text-muted)]">
                  {!history && !historyError
                    ? "Chargement…"
                    : historyError || (history?.warnings ?? []).length > 0
                      ? "Historique non disponible : Prometheus ne répond pas."
                      : "Aucune mesure sur cette période."}
                </p>
              </div>
            );
          })}
        </div>
      </div>

      <EventsTimeline events={events?.events ?? []} />
      <HealthStatus health={health} />
      <ResourceBars metrics={metrics} />
      <LogExplorer appName={appName} />
    </div>
  );
}

/** The charts add up all pods, so the limit of one pod is multiplied too. */
function totalLimit(metrics: AppMetricsPayload, metric: Metric): number | null {
  const one = parseQuantity(metric, metrics.resources?.limits?.[metric]);
  return one === null ? null : one * Math.max(metrics.pods.length, 1);
}

function toPoints(history: Series | null, metric: Metric): Point[] {
  const values = history?.series.find((item) => item.metric === metric)?.values ?? [];
  return values.map(([time, value]) => ({ time, value: Number(value) })).filter((point) => Number.isFinite(point.value));
}

/** The control plane sends zeros when it could not measure anything. */
function usage(metrics: AppMetricsPayload, metric: Metric): string {
  const value = metrics.pods.length > 0 ? parseQuantity(metric, metrics.totals[metric]) : null;
  return value === null ? "\u2014" : formatQuantity(metric, value);
}

function MetricsCards({ metrics }: { metrics: AppMetricsPayload }) {
  const cards = [
    {
      label: "CPU",
      value: usage(metrics, "cpu"),
      sub: metrics.pods.length > 0 ? `${metrics.pods.length} pod${metrics.pods.length > 1 ? "s" : ""}` : "non mesuré",
      icon: (
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 3v1.5M4.5 8.25H3m18 0h-1.5M4.5 12H3m18 0h-1.5m-15 3.75H3m18 0h-1.5M8.25 19.5V21M12 3v1.5m0 15V21m3.75-18v1.5m0 15V21m-9-1.5h10.5a2.25 2.25 0 002.25-2.25V6.75a2.25 2.25 0 00-2.25-2.25H6.75A2.25 2.25 0 004.5 6.75v10.5a2.25 2.25 0 002.25 2.25z" />
        </svg>
      ),
    },
    {
      label: "Mémoire",
      value: usage(metrics, "memory"),
      sub: "consommation actuelle",
      icon: (
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zm0 9.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zm0 9.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25a2.25 2.25 0 01-2.25-2.25v-2.25z" />
        </svg>
      ),
    },
    {
      label: "Redémarrages",
      value: metrics.uptime ? String(metrics.restarts) : "\u2014",
      sub: "tous les pods",
      icon: (
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182" />
        </svg>
      ),
    },
    {
      label: "En service depuis",
      value: metrics.uptime?.replace("d", " j").replace("h", " h").replace("m", " min") ?? "\u2014",
      sub: "pod le plus ancien",
      icon: (
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      ),
    },
  ];

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
      {cards.map((card) => (
        <div
          key={card.label}
          className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-sm)]"
        >
          <div className="flex items-center gap-2 text-[var(--color-text-muted)] mb-2">
            {card.icon}
            <span className="text-[11px] font-medium uppercase tracking-[0.16em]">{card.label}</span>
          </div>
          <div className="text-ui-metric text-xl font-semibold font-mono">{card.value}</div>
          <div className="text-xs text-[var(--color-text-muted)] mt-1">{card.sub}</div>
        </div>
      ))}
    </div>
  );
}

function EventsTimeline({ events }: { events: AppEvent[] }) {
  const recent = recentFirst(events.filter((event) => event.lastTimestamp)).slice(0, 20);
  if (recent.length === 0) return null;

  return (
    <div className={`overflow-hidden ${panel}`}>
      <div className="border-b border-[var(--color-border)] px-4 py-3">
        <h3 className="text-sm font-medium">Événements récents</h3>
      </div>
      <div className="max-h-[240px] overflow-y-auto">
        {recent.map((event, index) => (
          <div key={index} className="flex items-start gap-3 border-b border-[var(--color-border)] px-4 py-2 last:border-b-0">
            <span
              aria-hidden="true"
              className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${event.type === "Warning" ? "bg-amber-500" : "bg-emerald-500"}`}
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium">
                  {event.type === "Warning" && <span className="sr-only">Avertissement : </span>}
                  {event.reason}
                </span>
                {(event.count ?? 1) > 1 && (
                  <span className="rounded bg-[var(--color-bg)] px-1.5 py-0.5 text-[10px] text-[var(--color-text-muted)]">
                    {event.count} fois
                  </span>
                )}
                <span className="ml-auto text-[11px] tabular-nums text-[var(--color-text-muted)]">
                  {eventTime.format(new Date(event.lastTimestamp!))}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[var(--color-text-muted)] [overflow-wrap:anywhere]">{event.message}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ── Health Status ────────────────────────────────────────────────── */

function HealthStatus({ health }: { health: AppHealthPayload | null }) {
  if (!health) return null;

  const styles =
    health.healthy === true
      ? { badge: "bg-emerald-500/10 text-emerald-300 border-emerald-500/20", dot: "bg-emerald-500", label: "Répond" }
      : health.healthy === false
        ? { badge: "bg-red-500/10 text-red-300 border-red-500/20", dot: "bg-red-500", label: "Ne répond pas" }
        : { badge: "bg-amber-500/10 text-amber-300 border-amber-500/20", dot: "bg-amber-500", label: "Inconnu" };

  return (
    <div className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-sm)]">
      <div className="px-4 py-3 border-b border-[var(--color-border)] flex items-center justify-between">
        <h3 className="text-sm font-medium">Contrôle de santé</h3>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${styles.badge}`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${styles.dot}`} />
          {styles.label}
        </span>
      </div>
      <div className="p-4 space-y-3">
        <div className="flex items-center justify-between text-sm">
          <span className="text-[var(--color-text-muted)]">Chemin de santé</span>
          <span className="font-mono text-xs">{health.healthPath}</span>
        </div>
        <div className="flex items-center justify-between text-sm">
          <span className="text-[var(--color-text-muted)]">Prêt à recevoir du trafic</span>
          <span className="font-mono text-xs">
            {health.probes.readiness
              ? `${health.probes.readiness.path}:${health.probes.readiness.port} (${health.probes.readiness.periodSeconds}s)`
              : "non configuré"}
          </span>
        </div>
        <div className="flex items-center justify-between text-sm">
          <span className="text-[var(--color-text-muted)]">Toujours en vie</span>
          <span className="font-mono text-xs">
            {health.probes.liveness
              ? `${health.probes.liveness.path}:${health.probes.liveness.port} (${health.probes.liveness.periodSeconds}s)`
              : "non configuré"}
          </span>
        </div>

        {health.podConditions.length > 0 && (
          <div className="mt-3">
            <div className="text-xs uppercase tracking-wide text-[var(--color-text-muted)] font-medium mb-2">
              État des pods
            </div>
            <div className="space-y-2">
              {health.podConditions.map((pc) => (
                <div
                  key={pc.pod}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--color-bg)] px-3 py-2"
                >
                  <span className="min-w-0 text-xs font-mono [overflow-wrap:anywhere]">{pc.pod}</span>
                  <div className="flex items-center gap-3 text-xs shrink-0">
                    <span className="text-[var(--color-text-muted)]">{pc.phase}</span>
                    <span className="flex items-center gap-1">
                      <span
                        className={`h-2 w-2 rounded-full ${pc.ready ? "bg-emerald-500" : "bg-red-500"}`}
                      />
                      {pc.ready ? "Prêt" : "Pas prêt"}
                    </span>
                  </div>
                  {!pc.ready && pc.message && (
                    <span className="w-full text-xs text-amber-300 [overflow-wrap:anywhere]">{pc.message}</span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        <p className="text-xs text-[var(--color-text-muted)]">Actualisé toutes les 15 s</p>
      </div>
    </div>
  );
}
