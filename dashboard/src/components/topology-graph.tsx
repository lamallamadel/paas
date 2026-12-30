"use client";

import { useState } from "react";
import Link from "next/link";
import { appState, serviceState, type HealthState } from "@/lib/project-health";
import type { ProjectInfo, TopologyData, TopologyNode } from "@/lib/types";
import { usePolled } from "@/lib/use-polled";
import { panel, SERVICE_MODES, SERVICES } from "./detail";
import { ErrorPanel, LoadingPanel } from "./ui-state";

const STATUS: Record<HealthState, { color: string; label: string }> = {
  running: { color: "#10b981", label: "en ligne" },
  pending: { color: "#f59e0b", label: "en attente" },
  error: { color: "#ef4444", label: "en erreur" },
  unknown: { color: "#6b7280", label: "état inconnu" },
  idle: { color: "#6b7280", label: "non déployé" },
};

const SERVICE_ICONS: Record<string, string> = {
  postgres: "\u{1F5C4}",
  redis: "\u26A1",
  s3: "\u{1F4E6}",
  nats: "\u{1F4E8}",
  keycloak: "\u{1F511}",
};

const PER_ROW = 4;
const nodeWidth = 220;
const nodeHeight = 64;
const gapX = 32;
const gapY = 96;
const padding = 32;

const shorten = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

export function TopologyGraph({ projectName }: { projectName: string }) {
  const { data, error, reload } = usePolled<TopologyData>(
    `/api/projects/${projectName}/topology`,
    "La topologie n’a pas pu être chargée.",
    30_000
  );
  // The topology only knows pod phases. The project gives the same states as the other pages.
  const { data: project } = usePolled<ProjectInfo>(`/api/projects/${projectName}`, "");
  const [hoveredNode, setHoveredNode] = useState<string | null>(null);

  if (!data) return error ? <ErrorPanel message={error} onRetry={reload} /> : <LoadingPanel message="Lecture de la topologie…" />;

  if (data.nodes.length === 0) {
    return (
      <div className={`p-12 text-center ${panel}`}>
        <p className="text-sm text-[var(--color-text-muted)]">Ce projet n’a encore ni application ni service.</p>
      </div>
    );
  }

  const appNodes = data.nodes.filter((n) => n.type === "app");
  const serviceNodes = data.nodes.filter((n) => n.type === "service");

  // Layout: apps on top, services below, in rows of a few nodes.
  const rows: TopologyNode[][] = [];
  for (const nodes of [appNodes, serviceNodes]) {
    for (let i = 0; i < nodes.length; i += PER_ROW) rows.push(nodes.slice(i, i + PER_ROW));
  }
  const widest = Math.max(...rows.map((row) => row.length));
  const svgWidth = widest * nodeWidth + (widest - 1) * gapX + padding * 2;
  const svgHeight = rows.length * nodeHeight + (rows.length - 1) * gapY + padding * 2 + 24;

  const positions: Record<string, { x: number; y: number }> = {};
  rows.forEach((row, r) => {
    const offset = (svgWidth - row.length * nodeWidth - (row.length - 1) * gapX) / 2;
    row.forEach((node, i) => {
      positions[node.id] = { x: offset + i * (nodeWidth + gapX), y: padding + r * (nodeHeight + gapY) };
    });
  });

  /** Leaves by the side that faces the target, and goes under two nodes of the same row. */
  const edgePath = (from: { x: number; y: number }, to: { x: number; y: number }) => {
    const x1 = from.x + nodeWidth / 2;
    const x2 = to.x + nodeWidth / 2;
    if (from.y === to.y) {
      const y = from.y + nodeHeight;
      return `M ${x1} ${y} C ${x1} ${y + gapY / 2}, ${x2} ${y + gapY / 2}, ${x2} ${y}`;
    }
    const down = to.y > from.y;
    const y1 = down ? from.y + nodeHeight : from.y;
    const y2 = down ? to.y : to.y + nodeHeight;
    const bend = (down ? gapY : -gapY) / 2;
    return `M ${x1} ${y1} C ${x1} ${y1 + bend}, ${x2} ${y2 - bend}, ${x2} ${y2}`;
  };

  const touches = (edge: { from: string; to: string }) => edge.from === hoveredNode || edge.to === hoveredNode;
  const anyTouched = data.edges.some(touches);

  return (
    <div className={`overflow-hidden ${panel}`}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] px-4 py-3">
        <h3 className="text-sm font-medium">Topologie des services</h3>
        <div className="flex items-center gap-4 text-[11px] text-[var(--color-text-muted)]">
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-6 rounded bg-[var(--color-accent)]" />
            utilise le service
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-6 border-t border-dashed border-amber-400" />
            dépend de
          </span>
        </div>
      </div>

      <div className="overflow-x-auto p-4">
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="mx-auto w-full"
          style={{ minWidth: svgWidth * 0.75, maxWidth: svgWidth }}
        >
          {data.edges.map((edge) => {
            const from = positions[edge.from];
            const to = positions[edge.to];
            if (!from || !to) return null;
            const highlighted = !anyTouched || touches(edge);
            const dependsOn = edge.type === "depends-on";
            return (
              <path
                key={`${edge.from}-${edge.to}`}
                d={edgePath(from, to)}
                fill="none"
                stroke={dependsOn ? "#f59e0b" : "var(--color-accent)"}
                strokeWidth={highlighted ? 2 : 1}
                strokeDasharray={dependsOn ? "6,4" : "none"}
                opacity={highlighted ? 1 : 0.25}
                className="transition-opacity duration-150"
              />
            );
          })}

          {data.nodes.map((node) => {
            const pos = positions[node.id];
            const isApp = node.type === "app";
            const isHovered = hoveredNode === node.id;
            const state = project && (isApp ? appState(project, node.id).state : serviceState(project, node.id));
            const status = state ? STATUS[state] : null;
            const name = isApp ? node.id : (SERVICES[node.id]?.label ?? node.id);
            const detail = isApp
              ? node.ingress
                ? `\u{1F310} ${node.ingress}`
                : "\u{1F512} interne au cluster"
              : (SERVICE_MODES[node.mode ?? ""] ?? "");

            return (
              <Link
                key={node.id}
                href={`/projects/${projectName}/${isApp ? "apps" : "services"}/${node.id}`}
                aria-label={[name, status?.label].filter(Boolean).join(", ")}
                onMouseEnter={() => setHoveredNode(node.id)}
                onMouseLeave={() => setHoveredNode(null)}
                onFocus={() => setHoveredNode(node.id)}
                onBlur={() => setHoveredNode(null)}
              >
                <title>{[name, status?.label, node.ingress].filter(Boolean).join(" · ")}</title>
                <rect
                  x={pos.x}
                  y={pos.y}
                  width={nodeWidth}
                  height={nodeHeight}
                  rx={8}
                  fill={isHovered ? "var(--color-bg)" : "var(--color-surface)"}
                  stroke={isHovered ? "var(--color-accent)" : "var(--color-border)"}
                  strokeWidth={isHovered ? 1.5 : 1}
                  strokeDasharray={isApp ? "none" : "4,2"}
                  className="transition-all duration-150"
                />
                <circle cx={pos.x + 14} cy={pos.y + nodeHeight / 2} r={4} fill={status?.color ?? "transparent"} />
                <text x={pos.x + 28} y={pos.y + 28} fill="var(--color-text)" fontSize={13} fontWeight={500}>
                  {isApp ? "" : `${SERVICE_ICONS[node.id] ?? "\u2699\uFE0F"} `}
                  {shorten(name, 24)}
                </text>
                <text x={pos.x + 28} y={pos.y + 46} fill="var(--color-text-muted)" fontSize={11}>
                  {shorten(detail, 30)}
                </text>
              </Link>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
