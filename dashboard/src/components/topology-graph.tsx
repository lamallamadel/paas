"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

interface TopologyNode {
  id: string;
  type: "app" | "service";
  exposure?: "public" | "internal" | "none";
  status: "running" | "pending" | "error" | "unknown";
  mode?: "shared" | "dedicated";
  ingress?: string;
  port?: number;
  attachedServices?: string[];
  dependsOn?: string[];
}

interface TopologyEdge {
  from: string;
  to: string;
  type: "attached-service" | "depends-on";
}

interface TopologyData {
  project: string;
  namespace: string;
  nodes: TopologyNode[];
  edges: TopologyEdge[];
}

const STATUS_COLORS: Record<string, string> = {
  running: "#10b981",
  pending: "#f59e0b",
  error: "#ef4444",
  unknown: "#6b7280",
};

const SERVICE_ICONS: Record<string, string> = {
  postgres: "\u{1F5C4}",
  redis: "\u26A1",
  minio: "\u{1F4E6}",
  nats: "\u{1F4E8}",
  keycloak: "\u{1F511}",
};

export function TopologyGraph({ projectName }: { projectName: string }) {
  const [data, setData] = useState<TopologyData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hoveredNode, setHoveredNode] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch(`/api/projects/${projectName}/topology`, {
          cache: "no-store",
        });
        if (!res.ok) throw new Error("Failed to load topology");
        const json = await res.json();
        if (active) setData(json);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Failed to load");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [projectName]);

  if (loading) {
    return (
      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-12 text-center">
        <div className="inline-block w-5 h-5 border-2 border-[var(--color-accent)] border-t-transparent rounded-full animate-spin" />
        <p className="mt-3 text-sm text-[var(--color-text-muted)]">Loading topology...</p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-6 text-center">
        <p className="text-red-400">{error || "No topology data"}</p>
      </div>
    );
  }

  if (data.nodes.length === 0) {
    return (
      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-12 text-center">
        <p className="text-sm text-[var(--color-text-muted)]">No apps or services configured in this project</p>
      </div>
    );
  }

  const appNodes = data.nodes.filter((n) => n.type === "app");
  const serviceNodes = data.nodes.filter((n) => n.type === "service");

  // Layout: apps on top, services on bottom
  const nodeWidth = 180;
  const nodeHeight = 64;
  const gapX = 32;
  const gapY = 120;
  const paddingX = 40;
  const paddingY = 40;

  const appRowWidth = appNodes.length * nodeWidth + (appNodes.length - 1) * gapX;
  const svcRowWidth = serviceNodes.length * nodeWidth + (serviceNodes.length - 1) * gapX;
  const svgWidth = Math.max(appRowWidth, svcRowWidth) + paddingX * 2;
  const svgHeight = (serviceNodes.length > 0 ? 2 : 1) * nodeHeight + gapY + paddingY * 2;

  // Position nodes
  const positions: Record<string, { x: number; y: number }> = {};
  const appOffsetX = (svgWidth - appRowWidth) / 2;
  appNodes.forEach((node, i) => {
    positions[node.id] = {
      x: appOffsetX + i * (nodeWidth + gapX),
      y: paddingY,
    };
  });
  const svcOffsetX = (svgWidth - svcRowWidth) / 2;
  serviceNodes.forEach((node, i) => {
    positions[node.id] = {
      x: svcOffsetX + i * (nodeWidth + gapX),
      y: paddingY + nodeHeight + gapY,
    };
  });

  // Build edge highlight set
  const highlightEdges = new Set<string>();
  if (hoveredNode) {
    for (const edge of data.edges) {
      if (edge.from === hoveredNode || edge.to === hoveredNode) {
        highlightEdges.add(`${edge.from}-${edge.to}`);
      }
    }
  }

  return (
    <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] overflow-hidden">
      <div className="px-4 py-3 border-b border-[var(--color-border)] flex items-center justify-between">
        <h3 className="text-sm font-medium">Service Topology</h3>
        <div className="flex items-center gap-4 text-[10px] text-[var(--color-text-muted)]">
          <span className="flex items-center gap-1.5">
            <span className="w-6 h-0.5 bg-[var(--color-accent)] inline-block rounded" />
            service
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-6 h-0.5 border-t border-dashed border-amber-400 inline-block" />
            depends on
          </span>
        </div>
      </div>

      <div className="overflow-x-auto p-4">
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="w-full"
          style={{ minWidth: Math.min(svgWidth, 400), maxHeight: 400 }}
        >
          {/* Edges */}
          {data.edges.map((edge) => {
            const fromPos = positions[edge.from];
            const toPos = positions[edge.to];
            if (!fromPos || !toPos) return null;

            const x1 = fromPos.x + nodeWidth / 2;
            const y1 = fromPos.y + nodeHeight;
            const x2 = toPos.x + nodeWidth / 2;
            const y2 = toPos.y;

            const edgeKey = `${edge.from}-${edge.to}`;
            const isHighlighted = highlightEdges.size === 0 || highlightEdges.has(edgeKey);
            const isDependsOn = edge.type === "depends-on";

            return (
              <path
                key={edgeKey}
                d={`M ${x1} ${y1} C ${x1} ${y1 + gapY / 2}, ${x2} ${y2 - gapY / 2}, ${x2} ${y2}`}
                fill="none"
                stroke={isDependsOn ? "#f59e0b" : "var(--color-accent)"}
                strokeWidth={isHighlighted ? 2 : 1}
                strokeDasharray={isDependsOn ? "6,4" : "none"}
                opacity={isHighlighted ? 1 : 0.25}
                className="transition-opacity duration-150"
              />
            );
          })}

          {/* App nodes */}
          {appNodes.map((node) => {
            const pos = positions[node.id];
            if (!pos) return null;
            const isHovered = hoveredNode === node.id;

            return (
              <g
                key={node.id}
                onMouseEnter={() => setHoveredNode(node.id)}
                onMouseLeave={() => setHoveredNode(null)}
                className="cursor-pointer"
              >
                <rect
                  x={pos.x}
                  y={pos.y}
                  width={nodeWidth}
                  height={nodeHeight}
                  rx={8}
                  fill={isHovered ? "var(--color-bg)" : "var(--color-surface)"}
                  stroke={isHovered ? "var(--color-accent)" : "var(--color-border)"}
                  strokeWidth={isHovered ? 1.5 : 1}
                  className="transition-all duration-150"
                />
                {/* Status dot */}
                <circle
                  cx={pos.x + 14}
                  cy={pos.y + nodeHeight / 2}
                  r={4}
                  fill={STATUS_COLORS[node.status]}
                />
                {/* Name */}
                <text
                  x={pos.x + 26}
                  y={pos.y + nodeHeight / 2 - 6}
                  fill="var(--color-text)"
                  fontSize={12}
                  fontWeight={500}
                >
                  {node.id}
                </text>
                {/* Exposure label */}
                <text
                  x={pos.x + 26}
                  y={pos.y + nodeHeight / 2 + 10}
                  fill="var(--color-text-muted)"
                  fontSize={9}
                >
                  {node.exposure === "public" ? "\u{1F310} " : "\u{1F512} "}
                  {node.exposure ?? "internal"}
                  {node.ingress ? ` \u2022 ${node.ingress}` : ""}
                </text>

                {/* Clickable link overlay */}
                <Link href={`/projects/${projectName}/apps/${node.id}`}>
                  <rect
                    x={pos.x}
                    y={pos.y}
                    width={nodeWidth}
                    height={nodeHeight}
                    fill="transparent"
                  />
                </Link>
              </g>
            );
          })}

          {/* Service nodes */}
          {serviceNodes.map((node) => {
            const pos = positions[node.id];
            if (!pos) return null;
            const isHovered = hoveredNode === node.id;
            const icon = SERVICE_ICONS[node.id] || "\u2699\uFE0F";

            return (
              <g
                key={node.id}
                onMouseEnter={() => setHoveredNode(node.id)}
                onMouseLeave={() => setHoveredNode(null)}
              >
                <rect
                  x={pos.x}
                  y={pos.y}
                  width={nodeWidth}
                  height={nodeHeight}
                  rx={8}
                  fill={isHovered ? "var(--color-bg)" : "var(--color-surface)"}
                  stroke={isHovered ? "var(--color-accent)" : "var(--color-border)"}
                  strokeWidth={isHovered ? 1.5 : 1}
                  strokeDasharray="4,2"
                  className="transition-all duration-150"
                />
                {/* Status dot */}
                <circle
                  cx={pos.x + 14}
                  cy={pos.y + nodeHeight / 2}
                  r={4}
                  fill={STATUS_COLORS[node.status]}
                />
                {/* Icon + name */}
                <text
                  x={pos.x + 26}
                  y={pos.y + nodeHeight / 2 - 6}
                  fill="var(--color-text)"
                  fontSize={12}
                  fontWeight={500}
                >
                  {icon} {node.id}
                </text>
                {/* Mode */}
                <text
                  x={pos.x + 26}
                  y={pos.y + nodeHeight / 2 + 10}
                  fill="var(--color-text-muted)"
                  fontSize={9}
                >
                  {node.mode ?? "unknown"} service
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
