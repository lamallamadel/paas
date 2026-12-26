"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { LOG_TIME_RANGES } from "@/lib/time-ranges";
import { apiGet } from "@/lib/ui-api";
import { field, secondaryButton } from "./detail";
import { panel } from "./project-list";
import { RANGE_LABELS } from "./range-labels";

type LogEntry = { ts: string; line: string; labels: Record<string, string> };

const LIMIT = 500;
const time = new Intl.DateTimeFormat("fr-FR", {
  day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
});

/** Searches the logs kept by Loki, newest first. */
export function LogExplorer({ appName }: { appName: string }) {
  const [entries, setEntries] = useState<LogEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [range, setRange] = useState("1h");
  const [level, setLevel] = useState("");
  const [text, setText] = useState("");
  const [filter, setFilter] = useState("");
  const latest = useRef(0);

  useEffect(() => {
    const timer = window.setTimeout(() => setFilter(text.trim()), 400);
    return () => window.clearTimeout(timer);
  }, [text]);

  const search = useCallback(async () => {
    const current = ++latest.current;
    setLoading(true);
    try {
      const query = new URLSearchParams({ range, level, filter, limit: String(LIMIT) });
      const data = await apiGet<{ entries: LogEntry[] }>(`/api/apps/${appName}/logs-search?${query}`, {
        cache: "no-store",
      });
      if (current !== latest.current) return;
      setEntries(data.entries);
      setError(null);
    } catch {
      if (current !== latest.current) return;
      setEntries(null);
      setError("L’historique des logs n’est pas disponible. Loki ne répond peut-être pas.");
    } finally {
      if (current === latest.current) setLoading(false);
    }
  }, [appName, range, level, filter]);

  useEffect(() => {
    search();
  }, [search]);

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-[11rem_11rem_minmax(0,1fr)_auto] sm:items-end">
        <label className="text-sm font-medium">
          <span className="mb-2 block">Période</span>
          <select value={range} onChange={(event) => setRange(event.target.value)} className={field}>
            {LOG_TIME_RANGES.map((value) => (
              <option key={value} value={value}>
                {RANGE_LABELS[value]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium">
          <span className="mb-2 block">Niveau</span>
          <select value={level} onChange={(event) => setLevel(event.target.value)} className={field}>
            <option value="">Tous</option>
            <option value="warn">Avertissements</option>
            <option value="error">Erreurs</option>
          </select>
        </label>
        <label className="text-sm font-medium">
          <span className="mb-2 block">Contient</span>
          <input type="search" value={text} onChange={(event) => setText(event.target.value)} className={field} />
        </label>
        <button type="button" onClick={search} disabled={loading} className={secondaryButton}>
          Actualiser
        </button>
      </div>

      {error ? (
        <p role="alert" className={`px-5 py-4 text-sm ${panel}`}>
          {error}
        </p>
      ) : entries === null ? (
        <p className={`px-5 py-4 text-sm text-[var(--color-text-muted)] ${panel}`}>Recherche…</p>
      ) : (
        <>
          <p role="status" className="text-sm text-[var(--color-text-muted)]">
            {entries.length === 0
              ? "Aucune ligne ne correspond."
              : entries.length >= LIMIT
                ? `Les ${LIMIT} lignes les plus récentes. Affinez la recherche pour voir les autres.`
                : `${entries.length} ligne${entries.length > 1 ? "s" : ""}, la plus récente en premier`}
          </p>
          {entries.length > 0 && (
            <ul
              className={`max-h-[600px] divide-y divide-[var(--color-border)] overflow-y-auto! transition-opacity ${panel} ${loading ? "opacity-60" : ""}`}
            >
              {entries.map((entry, index) => (
                <li key={`${entry.ts}-${index}`}>
                  <LogLine entry={entry} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

function LogLine({ entry }: { entry: LogEntry }) {
  return (
    <details className="group font-mono text-[13px]">
      <summary className="flex cursor-pointer list-none flex-col gap-x-4 px-5 py-2 hover:bg-[var(--color-surface-hover)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--color-primary)] sm:flex-row">
        <time dateTime={entry.ts} className="shrink-0 tabular-nums text-[var(--color-text-muted)]">
          {time.format(new Date(entry.ts))}
        </time>
        <span className="min-w-0 line-clamp-2 [overflow-wrap:anywhere] group-open:line-clamp-none">{entry.line}</span>
      </summary>
      <div className="space-y-2 px-5 pb-3 text-[var(--color-text-muted)]">
        {prettyJson(entry.line) && (
          <pre className="whitespace-pre-wrap [overflow-wrap:anywhere]">{prettyJson(entry.line)}</pre>
        )}
        <p className="[overflow-wrap:anywhere]">
          {Object.entries(entry.labels)
            .map(([key, value]) => `${key}=${value}`)
            .join("  ")}
        </p>
      </div>
    </details>
  );
}

function prettyJson(line: string): string | null {
  if (!line.startsWith("{")) return null;
  try {
    return JSON.stringify(JSON.parse(line), null, 2);
  } catch {
    return null;
  }
}
