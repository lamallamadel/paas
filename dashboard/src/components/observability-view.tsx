"use client";

import { useState } from "react";
import { chartNote, chartsMessage, formatAxis, formatValue, toCurves, type AppCharts } from "@/lib/app-charts";
import { formatQuantity, parseQuantity, type Metric, type Point } from "@/lib/diagnostics";
import { readableWarning } from "@/lib/project-health";
import { METRICS_TIME_RANGES } from "@/lib/time-ranges";
import type { AppHealthPayload, AppMetricsPayload } from "@/lib/types";
import { usePolled } from "@/lib/use-polled";
import { Details, field, Issues, row, Section } from "./detail";
import { MetricsChart, TimeChart } from "./metrics-chart";
import { panel } from "./project-list";
import { RANGE_LABELS } from "./range-labels";
import { StatusText } from "./status-text";
import { ErrorPanel, LoadingPanel } from "./ui-state";

type Series = { range: string; series: Array<{ metric: string; values: [number, string][] }>; warnings?: string[] };

const CHARTS: Array<{ metric: Metric; title: string }> = [
  { metric: "cpu", title: "CPU" },
  { metric: "memory", title: "Mémoire" },
];

export function ObservabilityView({ appName }: { appName: string }) {
  const [range, setRange] = useState("1h");
  const base = `/api/apps/${appName}`;
  const { data: metrics, error, reload } = usePolled<AppMetricsPayload>(
    `${base}/metrics`,
    "Les mesures n’ont pas pu être chargées.",
    15_000
  );
  const { data: health } = usePolled<AppHealthPayload>(`${base}/health`, "", 15_000);
  const { data: history, error: historyError } = usePolled<Series>(
    `${base}/metrics-series?range=${range}&metrics=cpu,memory`,
    "L’historique n’a pas pu être chargé.",
    60_000
  );
  const { data: own, error: ownError } = usePolled<AppCharts>(`${base}/charts?range=${range}`, "", 60_000);

  if (!metrics) return error ? <ErrorPanel message={error} onRetry={reload} /> : <LoadingPanel />;

  // The control plane sends zeros when it could not measure anything.
  const measured = metrics.pods.length > 0;
  const issues = [...metrics.warnings, ...(health?.warnings ?? [])].map((text) =>
    text.startsWith("kubectl top") ? "La consommation actuelle n’est pas disponible." : readableWarning(text)
  );
  if (error) issues.push("La dernière actualisation a échoué : ces informations peuvent être périmées.");

  return (
    <div className="space-y-8">
      <h1 className="text-[28px] font-semibold leading-tight">Observabilité</h1>
      <Issues items={issues} />

      <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {CHARTS.map(({ metric, title }) => (
          <Usage
            key={metric}
            metric={metric}
            title={title}
            value={measured ? parseQuantity(metric, metrics.totals[metric]) : null}
            limit={totalLimit(metrics, metric)}
          />
        ))}
        <Figure title="Redémarrages" value={metrics.uptime ? String(metrics.restarts) : "—"} note="Tous les pods" />
        <Figure title="En service depuis" value={metrics.uptime?.replace("d", " j").replace("h", " h").replace("m", " min") ?? "—"} note="Pod le plus ancien" />
      </dl>

      <section aria-label="Historique" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 className="text-base font-semibold">Historique</h2>
          <label className="flex items-center gap-3 text-sm">
            Période
            <select value={range} onChange={(event) => setRange(event.target.value)} className={`${field} w-36!`}>
              {METRICS_TIME_RANGES.map((value) => (
                <option key={value} value={value}>
                  {RANGE_LABELS[value]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div
          className={`grid gap-6 transition-opacity xl:grid-cols-2 ${history && history.range !== range ? "opacity-60" : ""}`}
        >
          {CHARTS.map(({ metric, title }) => {
            const points = toPoints(history, metric);
            return points.length > 1 ? (
              <MetricsChart
                key={metric}
                metric={metric}
                title={title}
                points={points}
                limit={totalLimit(metrics, metric)}
              />
            ) : (
              <p key={metric} className={`p-5 text-sm ${panel}`}>
                <span className="block font-semibold">{title}</span>
                <span className="mt-1 block text-[var(--color-text-muted)]">
                  {!history && !historyError
                    ? "Chargement…"
                    : historyError || (history?.warnings ?? []).length > 0
                      ? "Historique non disponible : Prometheus ne répond pas."
                      : "Aucune mesure sur cette période."}
                </span>
              </p>
            );
          })}
        </div>
      </section>

      <OwnMeasures answer={own} failed={Boolean(ownError)} loading={own !== null && own.range !== range} />

      {health && (
        <div className="grid gap-10 xl:grid-cols-[minmax(0,1fr)_20rem]">
          <Section
            title="Réponse aux contrôles de santé"
            empty={
              health.podConditions.length === 0 &&
              (issues.length > 0 ? "Information non disponible." : "Aucun pod.")
            }
          >
            {health.podConditions.map((pod) => (
              <li key={pod.pod} className={`${row} flex-wrap gap-y-1`}>
                <span className="min-w-0 font-mono text-[13px] [overflow-wrap:anywhere]">{pod.pod}</span>
                <StatusText tone={pod.ready ? "ok" : "error"}>{pod.ready ? "Répond" : "Ne répond pas"}</StatusText>
                {!pod.ready && pod.message && (
                  <span className="w-full text-[var(--color-text-muted)] [overflow-wrap:anywhere]">{pod.message}</span>
                )}
              </li>
            ))}
          </Section>
          <Details
            title="Contrôles configurés"
            rows={[
              ["Prêt à recevoir du trafic", probe(health.probes.readiness)],
              ["Toujours en vie", probe(health.probes.liveness)],
            ]}
          />
        </div>
      )}
    </div>
  );
}

/** What the app measures itself, for the period chosen above. */
function OwnMeasures({ answer, failed, loading }: { answer: AppCharts | null; failed: boolean; loading: boolean }) {
  const message = answer ? chartsMessage(answer) : failed ? "Ces mesures n’ont pas pu être chargées." : "Chargement…";
  return (
    <section aria-label="Mesures de l’application" className="space-y-4">
      <h2 className="text-base font-semibold">Mesures de l’application</h2>
      {answer?.public && (
        <Issues items={["Ces mesures sont aussi lisibles depuis Internet. Publiez-les sur un autre port que celui du site."]} />
      )}
      {message && (
        <p className={`p-5 text-sm text-[var(--color-text-muted)] [overflow-wrap:anywhere] ${panel}`}>{message}</p>
      )}
      <div className={`grid gap-6 transition-opacity xl:grid-cols-2 ${loading ? "opacity-60" : ""}`}>
        {answer?.charts.map((chart) => {
          const curves = toCurves(chart.series);
          if (curves.length === 0) {
            return message ? null : (
              <p key={chart.title} className={`p-5 text-sm ${panel}`}>
                <span className="block font-semibold">{chart.title}</span>
                <span className="mt-1 block text-[var(--color-text-muted)]">Aucune mesure sur cette période.</span>
              </p>
            );
          }
          return (
            <TimeChart
              key={chart.title}
              title={chart.title}
              curves={curves.length === 1 && !chart.by ? [{ ...curves[0], label: chart.title }] : curves}
              format={(value) => formatValue(value, chart.unit, chart.show)}
              formatTick={formatAxis}
              limit={chart.above}
              limitName="Alerte"
              note={chartNote(chart)}
            />
          );
        })}
      </div>
    </section>
  );
}

/** The charts add up all pods, so the limit of one pod is multiplied too. */
function totalLimit(metrics: AppMetricsPayload, metric: Metric): number | null {
  const one = parseQuantity(metric, metrics.resources?.limits?.[metric]);
  return one === null ? null : one * Math.max(metrics.pods.length, 1);
}

function toPoints(history: Series | null, metric: Metric): Point[] {
  const values = history?.series.find((item) => item.metric === metric)?.values ?? [];
  return values
    .map(([time, value]) => ({ time, value: Number(value) }))
    .filter((point) => Number.isFinite(point.value));
}

function probe(value: AppHealthPayload["probes"]["readiness"]) {
  if (!value) return "Non configuré";
  return `${value.path ?? ""} sur le port ${value.port ?? "?"}${value.periodSeconds ? `, toutes les ${value.periodSeconds} s` : ""}`.trim();
}

function Usage({
  metric,
  title,
  value,
  limit,
}: {
  metric: Metric;
  title: string;
  value: number | null;
  limit: number | null;
}) {
  const share = value !== null && limit ? value / limit : null;
  const color =
    share !== null && share > 0.9
      ? "bg-[var(--color-error)]"
      : share !== null && share > 0.7
        ? "bg-[var(--color-warning)]"
        : "bg-[var(--color-primary)]";
  return (
    <Figure
      title={title}
      value={value === null ? "—" : formatQuantity(metric, value)}
      note={
        limit === null
          ? "Sans limite"
          : share === null
            ? `Limite ${formatQuantity(metric, limit)}`
            : `${Math.round(share * 100)} % de la limite (${formatQuantity(metric, limit)})`
      }
    >
      {share !== null && (
        <span aria-hidden="true" className="mt-3 block h-1.5 overflow-hidden rounded-full bg-[var(--color-border)]">
          <span className={`block h-full rounded-full ${color}`} style={{ width: `${Math.min(share, 1) * 100}%` }} />
        </span>
      )}
    </Figure>
  );
}

function Figure({
  title,
  value,
  note,
  children,
}: {
  title: string;
  value: string;
  note: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={`p-5 ${panel}`}>
      <dt className="text-sm text-[var(--color-text-muted)]">{title}</dt>
      <dd>
        <span className="mt-1 block text-2xl font-semibold">{value}</span>
        <span className="mt-1 block text-sm text-[var(--color-text-muted)]">{note}</span>
        {children}
      </dd>
    </div>
  );
}
