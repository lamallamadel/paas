"use client";

import { useEffect, useRef, useState } from "react";
import { valueTicks, type Curve } from "@/lib/app-charts";
import { axisTicks, formatQuantity, splitAtGaps, type Metric, type Point } from "@/lib/diagnostics";

const HEIGHT = 200;
const PAD = { top: 16, right: 16, bottom: 26, left: 58 };
const LONG_RANGE = 26 * 3600;

const hour = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" });
const day = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" });
const full = new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short" });
const at = (seconds: number) => new Date(seconds * 1000);

const color = (curves: Curve[], index: number) =>
  curves.length > 1 ? `var(--color-chart-${index + 1})` : "var(--color-primary)";

/** CPU or memory over time, with the limit of the app when it is in sight. */
export function MetricsChart({ metric, title, points, limit }: { metric: Metric; title: string; points: Point[]; limit: number | null }) {
  return (
    <TimeChart
      title={title}
      curves={[{ label: title, points }]}
      format={(value) => formatQuantity(metric, value)}
      ticks={(_, highest) => axisTicks(metric, highest)}
      limit={limit}
      limitName="Limite"
      note={limit === null ? "Sans limite" : `Limite ${formatQuantity(metric, limit)}`}
    />
  );
}

/** Up to five curves on one scale. Their points share the same dates. */
export function TimeChart({
  title,
  curves,
  format,
  formatTick = format,
  ticks: chooseTicks = valueTicks,
  limit,
  limitName,
  note,
}: {
  title: string;
  curves: Curve[];
  format: (value: number) => string;
  formatTick?: (value: number) => string;
  ticks?: (lowest: number, highest: number) => number[];
  limit: number | null;
  limitName: string;
  note: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    if (!box.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(entry.contentRect.width, 240)));
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  const times = [...new Set(curves.flatMap((curve) => curve.points.map((point) => point.time)))].sort((a, b) => a - b);
  const byTime = curves.map((curve) => new Map(curve.points.map((point) => [point.time, point.value])));
  const all = curves.flatMap((curve) => curve.points.map((point) => point.value));
  const highest = Math.max(...all);
  // A limit far above the usage would flatten the line: it is then only written in the caption.
  const showLimit = limit !== null && highest > limit / 4;
  const ticks = chooseTicks(Math.min(...all), showLimit ? Math.max(highest, limit) : highest);
  const bottom = ticks[0];
  const top = ticks[ticks.length - 1];
  const start = times[0];
  const span = times[times.length - 1] - start || 1;
  const plotWidth = width - PAD.left - PAD.right;
  const plotHeight = HEIGHT - PAD.top - PAD.bottom;
  const x = (time: number) => PAD.left + ((time - start) / span) * plotWidth;
  const y = (value: number) => PAD.top + plotHeight * (1 - (value - bottom) / (top - bottom));
  const labels = width < 480 ? 3 : 5;
  const shown = active === null ? null : times[Math.min(active, times.length - 1)];
  const single = curves.length === 1;
  const valueAt = (index: number, time: number) => {
    const value = byTime[index].get(time);
    return value === undefined ? "—" : format(value);
  };

  function follow(event: React.PointerEvent<SVGSVGElement>) {
    const left = event.clientX - event.currentTarget.getBoundingClientRect().left;
    const time = start + ((left - PAD.left) / plotWidth) * span;
    let nearest = 0;
    times.forEach((candidate, index) => {
      if (Math.abs(candidate - time) < Math.abs(times[nearest] - time)) nearest = index;
    });
    setActive(nearest);
  }

  function move(event: React.KeyboardEvent) {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    setActive((current) => Math.min(Math.max((current ?? times.length - 1) + step, 0), times.length - 1));
  }

  return (
    <figure className="min-w-0 rounded-[14px] border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-x-4 text-sm">
        <span className="font-semibold">{title}</span>
        <span className="text-[var(--color-text-muted)]" aria-live="polite">
          {shown === null ? (
            note
          ) : single ? (
            <>
              <strong className="text-[var(--color-text)]">{valueAt(0, shown)}</strong> le {full.format(at(shown))}
            </>
          ) : (
            `Le ${full.format(at(shown))}`
          )}
        </span>
      </figcaption>
      {!single && (
        <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm" aria-label={`Courbes de ${title}`}>
          {curves.map((curve, index) => (
            <li key={curve.label} className="flex min-w-0 items-center gap-2">
              <span aria-hidden="true" className="h-0.5 w-4 shrink-0 rounded" style={{ background: color(curves, index) }} />
              <span className="text-[var(--color-text-muted)] [overflow-wrap:anywhere]">{curve.label || "Sans nom"}</span>
              <strong className="whitespace-nowrap tabular-nums">{valueAt(index, shown ?? times[times.length - 1])}</strong>
            </li>
          ))}
        </ul>
      )}
      <div ref={box} className="mt-3">
        <svg
          width={width}
          height={HEIGHT}
          role="img"
          aria-label={`${title}, ${
            single ? `dernière valeur ${format(curves[0].points[curves[0].points.length - 1].value)}` : `${curves.length} courbes`
          }, maximum ${format(highest)}. Flèches gauche et droite pour lire les valeurs.`}
          tabIndex={0}
          onPointerMove={follow}
          onPointerDown={follow}
          onPointerLeave={() => setActive(null)}
          onKeyDown={move}
          onBlur={() => setActive(null)}
          className="block max-w-full touch-pan-y rounded focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]"
        >
          {ticks.map((tick) => (
            <g key={tick}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} stroke="var(--color-border)" />
              <text x={PAD.left - 10} y={y(tick) + 4} textAnchor="end" fontSize={12} fill="var(--color-text-muted)">
                {formatTick(tick)}
              </text>
            </g>
          ))}
          {Array.from({ length: labels }, (_, index) => {
            const time = start + (span * index) / (labels - 1);
            return (
              <text
                key={index}
                x={x(time)}
                y={HEIGHT - 6}
                textAnchor={index === 0 ? "start" : index === labels - 1 ? "end" : "middle"}
                fontSize={12}
                fill="var(--color-text-muted)"
              >
                {(span > LONG_RANGE ? day : hour).format(at(time))}
              </text>
            );
          })}
          {showLimit && (
            <g>
              <line
                x1={PAD.left}
                x2={width - PAD.right}
                y1={y(limit)}
                y2={y(limit)}
                stroke="var(--color-text-muted)"
                strokeWidth={1.5}
                strokeDasharray="6 4"
              />
              <text x={width - PAD.right} y={y(limit) - 5} textAnchor="end" fontSize={12} fill="var(--color-text-muted)">
                {limitName} {format(limit)}
              </text>
            </g>
          )}
          {curves.map((curve, index) =>
            splitAtGaps(curve.points).map((part) =>
              part.length === 1 ? (
                <circle
                  key={`${curve.label} ${part[0].time}`}
                  cx={x(part[0].time)}
                  cy={y(part[0].value)}
                  r={2}
                  fill={color(curves, index)}
                />
              ) : (
                <polyline
                  key={`${curve.label} ${part[0].time}`}
                  points={part.map((point) => `${x(point.time).toFixed(1)},${y(point.value).toFixed(1)}`).join(" ")}
                  fill="none"
                  stroke={color(curves, index)}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              )
            )
          )}
          {shown !== null && (
            <line x1={x(shown)} x2={x(shown)} y1={PAD.top} y2={HEIGHT - PAD.bottom} stroke="var(--color-text-muted)" />
          )}
          {curves.map((curve, index) => {
            const last = curve.points[curve.points.length - 1];
            const time = shown ?? last.time;
            const value = byTime[index].get(time);
            return value === undefined ? null : (
              <circle
                key={curve.label}
                cx={x(time)}
                cy={y(value)}
                r={4}
                fill={color(curves, index)}
                stroke="var(--color-surface)"
                strokeWidth={2}
              />
            );
          })}
        </svg>
      </div>
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-[var(--color-text-muted)]">Voir les valeurs</summary>
        <div className="mt-2 max-h-60 overflow-auto">
          <table className="w-full tabular-nums">
            <thead className="text-left text-[var(--color-text-muted)]">
              <tr>
                <th className="py-1.5 font-medium">Date</th>
                {curves.map((curve) => (
                  <th key={curve.label} className="py-1.5 pl-4 text-right font-medium">
                    {curve.label || "Sans nom"}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...times].reverse().map((time) => (
                <tr key={time} className="border-t border-[var(--color-border)]">
                  <td className="whitespace-nowrap py-1.5">{full.format(at(time))}</td>
                  {curves.map((curve, index) => (
                    <td key={curve.label} className="whitespace-nowrap py-1.5 pl-4 text-right">
                      {valueAt(index, time)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
