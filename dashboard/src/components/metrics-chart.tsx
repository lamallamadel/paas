"use client";

import { useEffect, useRef, useState } from "react";
import { axisTicks, formatQuantity, splitAtGaps, type Metric, type Point } from "@/lib/diagnostics";

const HEIGHT = 200;
const PAD = { top: 16, right: 16, bottom: 26, left: 58 };
const LONG_RANGE = 26 * 3600;

const hour = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" });
const day = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" });
const full = new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short" });
const at = (seconds: number) => new Date(seconds * 1000);

/** One metric over time, on its own scale, with the limit of the app when it is in sight. */
export function MetricsChart({
  metric,
  title,
  points,
  limit,
}: {
  metric: Metric;
  title: string;
  points: Point[];
  limit: number | null;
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

  const highest = Math.max(...points.map((point) => point.value));
  // A limit far above the usage would flatten the line: it is then only written in the caption.
  const showLimit = limit !== null && highest > limit / 4;
  const ticks = axisTicks(metric, showLimit ? Math.max(highest, limit) : highest);
  const top = ticks[ticks.length - 1];
  const start = points[0].time;
  const span = points[points.length - 1].time - start || 1;
  const plotWidth = width - PAD.left - PAD.right;
  const plotHeight = HEIGHT - PAD.top - PAD.bottom;
  const x = (time: number) => PAD.left + ((time - start) / span) * plotWidth;
  const y = (value: number) => PAD.top + plotHeight * (1 - value / top);
  const labels = width < 480 ? 3 : 5;
  const shown = active === null ? null : points[Math.min(active, points.length - 1)];
  const last = points[points.length - 1];

  function follow(event: React.PointerEvent<SVGSVGElement>) {
    const left = event.clientX - event.currentTarget.getBoundingClientRect().left;
    const time = start + ((left - PAD.left) / plotWidth) * span;
    let nearest = 0;
    points.forEach((point, index) => {
      if (Math.abs(point.time - time) < Math.abs(points[nearest].time - time)) nearest = index;
    });
    setActive(nearest);
  }

  function move(event: React.KeyboardEvent) {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    setActive((current) => Math.min(Math.max((current ?? points.length - 1) + step, 0), points.length - 1));
  }

  return (
    <figure className="min-w-0 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-sm)]">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-x-4 text-sm">
        <span className="font-semibold">{title}</span>
        <span className="text-[var(--color-text-muted)]" aria-live="polite">
          {shown ? (
            <>
              <strong className="text-[var(--color-text)]">{formatQuantity(metric, shown.value)}</strong> le{" "}
              {full.format(at(shown.time))}
            </>
          ) : limit !== null ? (
            `Limite ${formatQuantity(metric, limit)}`
          ) : (
            "Sans limite"
          )}
        </span>
      </figcaption>
      <div ref={box} className="mt-3">
        <svg
          width={width}
          height={HEIGHT}
          role="img"
          aria-label={`${title}, dernière valeur ${formatQuantity(metric, last.value)}, maximum ${formatQuantity(metric, highest)}. Flèches gauche et droite pour lire les valeurs.`}
          tabIndex={0}
          onPointerMove={follow}
          onPointerDown={follow}
          onPointerLeave={() => setActive(null)}
          onKeyDown={move}
          onBlur={() => setActive(null)}
          className="block max-w-full touch-pan-y rounded focus-visible:outline-2 focus-visible:outline-[var(--color-accent)]"
        >
          {ticks.map((tick) => (
            <g key={tick}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} stroke="var(--color-border)" />
              <text x={PAD.left - 10} y={y(tick) + 4} textAnchor="end" fontSize={12} fill="var(--color-text-muted)">
                {formatQuantity(metric, tick)}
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
                Limite {formatQuantity(metric, limit)}
              </text>
            </g>
          )}
          {splitAtGaps(points).map((part) =>
            part.length === 1 ? (
              <circle key={part[0].time} cx={x(part[0].time)} cy={y(part[0].value)} r={2} fill="var(--color-accent)" />
            ) : (
              <polyline
                key={part[0].time}
                points={part.map((point) => `${x(point.time).toFixed(1)},${y(point.value).toFixed(1)}`).join(" ")}
                fill="none"
                stroke="var(--color-accent)"
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            )
          )}
          {shown && (
            <line x1={x(shown.time)} x2={x(shown.time)} y1={PAD.top} y2={HEIGHT - PAD.bottom} stroke="var(--color-text-muted)" />
          )}
          <circle
            cx={x((shown ?? last).time)}
            cy={y((shown ?? last).value)}
            r={4}
            fill="var(--color-accent)"
            stroke="var(--color-surface)"
            strokeWidth={2}
          />
        </svg>
      </div>
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-[var(--color-text-muted)]">Voir les valeurs</summary>
        <div className="mt-2 max-h-60 overflow-y-auto">
          <table className="w-full tabular-nums">
            <thead className="text-left text-[var(--color-text-muted)]">
              <tr>
                <th className="py-1.5 font-medium">Date</th>
                <th className="py-1.5 text-right font-medium">{title}</th>
              </tr>
            </thead>
            <tbody>
              {[...points].reverse().map((point) => (
                <tr key={point.time} className="border-t border-[var(--color-border)]">
                  <td className="py-1.5">{full.format(at(point.time))}</td>
                  <td className="py-1.5 text-right">{formatQuantity(metric, point.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
