"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { LOG_TIME_RANGES } from "@/lib/time-ranges";

interface LogEntry {
  ts: string;
  line: string;
  labels: Record<string, string>;
}

interface LogSearchResponse {
  entries: LogEntry[];
  total: number;
}
const LOG_LEVELS = ["", "info", "warn", "error"] as const;

export function LogExplorer({ appName }: { appName: string }) {
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [range, setRange] = useState<string>("1h");
  const [filter, setFilter] = useState("");
  const [level, setLevel] = useState("");
  const [expandedIdx, setExpandedIdx] = useState<number | null>(null);
  const filterRef = useRef<HTMLInputElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  const fetchLogs = useCallback(
    async (searchFilter: string, searchRange: string, searchLevel: string) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({ range: searchRange });
        if (searchFilter) params.set("filter", searchFilter);
        if (searchLevel) params.set("level", searchLevel);
        params.set("limit", "500");

        const res = await fetch(
          `/api/apps/${appName}/logs-search?${params}`,
          { cache: "no-store" }
        );

        if (!res.ok) {
          const body = await res.json().catch(() => ({ error: "Request failed" }));
          setError(body.error || `HTTP ${res.status}`);
          return;
        }

        const data: LogSearchResponse = await res.json();
        setEntries(data.entries);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to fetch logs");
      } finally {
        setLoading(false);
      }
    },
    [appName]
  );

  // Initial load
  useEffect(() => {
    fetchLogs(filter, range, level);
  }, [range, level]); // eslint-disable-line react-hooks/exhaustive-deps

  // Debounced filter search
  const handleFilterChange = (value: string) => {
    setFilter(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => fetchLogs(value, range, level), 400);
  };

  const handleFilterKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      fetchLogs(filter, range, level);
    }
  };

  const toggleExpand = (idx: number) => {
    setExpandedIdx(expandedIdx === idx ? null : idx);
  };

  const tryParseJson = (line: string): Record<string, unknown> | null => {
    try {
      const parsed = JSON.parse(line);
      if (typeof parsed === "object" && parsed !== null) return parsed;
    } catch {
      // not JSON
    }
    return null;
  };

  const getLevelColor = (entry: LogEntry): string => {
    const lvl = entry.labels.level?.toLowerCase();
    if (lvl) {
      if (lvl === "error" || lvl === "fatal") return "text-red-400";
      if (lvl === "warn" || lvl === "warning") return "text-amber-400";
      if (lvl === "debug" || lvl === "trace") return "text-[var(--color-text-muted)]";
      return "text-[var(--color-text)]";
    }
    const lower = entry.line.toLowerCase();
    if (lower.includes('"level":"error"') || lower.includes("level=error") || lower.includes(" error "))
      return "text-red-400";
    if (lower.includes('"level":"warn"') || lower.includes("level=warn") || lower.includes(" warn "))
      return "text-amber-400";
    if (lower.includes('"level":"debug"') || lower.includes("level=debug"))
      return "text-[var(--color-text-muted)]";
    return "text-[var(--color-text)]";
  };

  return (
    <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] overflow-hidden">
      {/* Search controls */}
      <div className="px-4 py-3 border-b border-[var(--color-border)] space-y-2">
        <div className="flex items-center gap-3">
          <h3 className="text-sm font-medium shrink-0">Log Explorer</h3>

          {/* Time range pills */}
          <div className="flex gap-1 ml-auto">
            {LOG_TIME_RANGES.map((r) => (
              <button
                key={r}
                onClick={() => setRange(r)}
                className={`px-2 py-0.5 text-xs rounded transition-colors ${
                  range === r
                    ? "bg-[var(--color-accent)] text-[var(--color-text-inverse)]"
                    : "bg-[var(--color-bg)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Search input */}
          <div className="relative flex-1">
            <svg
              className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--color-text-muted)]"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z"
              />
            </svg>
            <input
              ref={filterRef}
              type="text"
              value={filter}
              onChange={(e) => handleFilterChange(e.target.value)}
              onKeyDown={handleFilterKeyDown}
              placeholder="Search logs..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded bg-[var(--color-bg)] border border-[var(--color-border)] text-[var(--color-text)] placeholder:text-[var(--color-text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]"
            />
          </div>

          {/* Level filter */}
          <select
            value={level}
            onChange={(e) => setLevel(e.target.value)}
            className="px-2 py-1.5 text-xs rounded bg-[var(--color-bg)] border border-[var(--color-border)] text-[var(--color-text)] focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]"
          >
            {LOG_LEVELS.map((l) => (
              <option key={l} value={l}>
                {l || "All levels"}
              </option>
            ))}
          </select>

          {/* Refresh */}
          <button
            onClick={() => fetchLogs(filter, range, level)}
            disabled={loading}
            className="px-2 py-1.5 text-xs rounded bg-[var(--color-bg)] border border-[var(--color-border)] text-[var(--color-text-muted)] hover:text-[var(--color-text)] disabled:opacity-50 transition-colors"
          >
            {loading ? (
              <span className="inline-block w-3 h-3 border border-current border-t-transparent rounded-full animate-spin" />
            ) : (
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182"
                />
              </svg>
            )}
          </button>
        </div>
      </div>

      {/* Error */}
      {error && (
        <div className="px-4 py-3 text-xs text-amber-400 bg-amber-500/10 border-b border-amber-500/20">
          {error}
        </div>
      )}

      {/* Log entries */}
      <div className="max-h-[480px] overflow-y-auto">
        {entries.length === 0 && !loading && !error && (
          <div className="p-8 text-center text-sm text-[var(--color-text-muted)]">
            No log entries found
          </div>
        )}

        {loading && entries.length === 0 && (
          <div className="p-8 text-center">
            <div className="inline-block w-4 h-4 border-2 border-[var(--color-accent)] border-t-transparent rounded-full animate-spin" />
            <p className="mt-2 text-xs text-[var(--color-text-muted)]">Querying Loki...</p>
          </div>
        )}

        {entries.map((entry, idx) => {
          const json = expandedIdx === idx ? tryParseJson(entry.line) : null;
          const ts = new Date(entry.ts);
          const timeStr = `${ts.getHours().toString().padStart(2, "0")}:${ts
            .getMinutes()
            .toString()
            .padStart(2, "0")}:${ts.getSeconds().toString().padStart(2, "0")}`;

          return (
            <div
              key={idx}
              className="border-b border-[var(--color-border)] last:border-b-0 hover:bg-[var(--color-bg)] transition-colors cursor-pointer"
              onClick={() => toggleExpand(idx)}
            >
              <div className="px-4 py-1.5 flex items-start gap-3 text-xs font-mono">
                <span className="text-[var(--color-text-muted)] shrink-0 tabular-nums">
                  {timeStr}
                </span>
                <span className={`break-all ${getLevelColor(entry)}`}>
                  {entry.line.length > 300 && expandedIdx !== idx
                    ? entry.line.slice(0, 300) + "..."
                    : entry.line}
                </span>
              </div>

              {/* Expanded JSON view */}
              {expandedIdx === idx && json && (
                <div className="px-4 pb-2 ml-16">
                  <pre className="text-[10px] text-[var(--color-text-muted)] bg-[var(--color-bg)] rounded p-2 overflow-x-auto">
                    {JSON.stringify(json, null, 2)}
                  </pre>
                </div>
              )}

              {/* Expanded labels */}
              {expandedIdx === idx && Object.keys(entry.labels).length > 0 && (
                <div className="px-4 pb-2 ml-16 flex flex-wrap gap-1">
                  {Object.entries(entry.labels).map(([k, v]) => (
                    <span
                      key={k}
                      className="inline-flex text-[10px] bg-[var(--color-bg)] text-[var(--color-text-muted)] rounded px-1.5 py-0.5"
                    >
                      {k}={v}
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Footer */}
      <div className="px-4 py-2 border-t border-[var(--color-border)] text-[10px] text-[var(--color-text-muted)] flex items-center justify-between">
        <span>{entries.length} entries</span>
        <span>Range: {range} | Source: Loki</span>
      </div>
    </div>
  );
}
