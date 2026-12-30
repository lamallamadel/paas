"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw, Search } from "lucide-react";
import { LOG_TIME_RANGES } from "@/lib/time-ranges";
import { apiGet } from "@/lib/ui-api";
import { panel } from "./detail";

type LogEntry = { ts: string; line: string; labels: Record<string, string> };

const LIMIT = 500;
const control =
  "rounded border border-[var(--color-border)] bg-[var(--color-bg)] py-1.5 text-xs text-[var(--color-text)] placeholder:text-[var(--color-text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]";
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
    <div className={`overflow-hidden ${panel}`}>
      <div className="space-y-2 border-b border-[var(--color-border)] px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="text-sm font-medium">Historique des logs</h3>
          <div className="ml-auto flex flex-wrap gap-1">
            {LOG_TIME_RANGES.map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={range === value}
                onClick={() => setRange(value)}
                className={`cursor-pointer rounded px-2 py-0.5 text-xs transition-colors ${
                  range === value
                    ? "bg-[var(--color-accent)] text-white"
                    : "bg-[var(--color-bg)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
                }`}
              >
                {value.replace("d", " j").replace("h", " h").replace("m", " min")}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-48 flex-1">
            <Search
              aria-hidden="true"
              className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--color-text-muted)]"
            />
            <input
              type="search"
              aria-label="Rechercher dans les logs"
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder="Rechercher dans les logs"
              className={`w-full pl-8 pr-3 ${control}`}
            />
          </div>
          <select aria-label="Niveau" value={level} onChange={(event) => setLevel(event.target.value)} className={`px-2 ${control}`}>
            <option value="">Tous les niveaux</option>
            <option value="warn">Avertissements</option>
            <option value="error">Erreurs</option>
          </select>
          <button
            type="button"
            onClick={search}
            disabled={loading}
            aria-label="Actualiser les logs"
            className={`cursor-pointer px-2 disabled:opacity-50 ${control}`}
          >
            <RefreshCw aria-hidden="true" className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="border-b border-amber-500/20 bg-amber-500/10 px-4 py-3 text-xs text-amber-300">
          {error}
        </div>
      )}

      <div className={`max-h-[480px] overflow-y-auto transition-opacity ${loading && entries ? "opacity-60" : ""}`}>
        {!error && !entries?.length && (
          <p className="p-8 text-center text-sm text-[var(--color-text-muted)]">
            {entries === null ? "Recherche…" : "Aucune ligne ne correspond."}
          </p>
        )}
        {entries?.map((entry, index) => <LogLine key={`${entry.ts}-${index}`} entry={entry} />)}
      </div>

      <div className="border-t border-[var(--color-border)] px-4 py-2 text-[11px] text-[var(--color-text-muted)]">
        {!entries
          ? "Source : Loki"
          : entries.length >= LIMIT
            ? `Les ${LIMIT} lignes les plus récentes. Affinez la recherche pour voir les autres.`
            : `${entries.length} ligne${entries.length > 1 ? "s" : ""}, la plus récente en premier`}
      </div>
    </div>
  );
}

function LogLine({ entry }: { entry: LogEntry }) {
  const json = prettyJson(entry.line);
  return (
    <details className="group border-b border-[var(--color-border)] font-mono text-xs last:border-b-0">
      <summary className="flex cursor-pointer list-none items-start gap-3 px-4 py-1.5 transition-colors hover:bg-[var(--color-bg)]">
        <time dateTime={entry.ts} className="shrink-0 tabular-nums text-[var(--color-text-muted)]">
          {time.format(new Date(entry.ts))}
        </time>
        <span className={`min-w-0 line-clamp-2 [overflow-wrap:anywhere] group-open:line-clamp-none ${levelColor(entry)}`}>
          {entry.line}
        </span>
      </summary>
      <div className="space-y-2 px-4 pb-2 text-[11px] text-[var(--color-text-muted)]">
        {json && <pre className="whitespace-pre-wrap rounded bg-[var(--color-bg)] p-2 [overflow-wrap:anywhere]">{json}</pre>}
        <div className="flex flex-wrap gap-1">
          {Object.entries(entry.labels).map(([key, value]) => (
            <span key={key} className="rounded bg-[var(--color-bg)] px-1.5 py-0.5 [overflow-wrap:anywhere]">
              {key}={value}
            </span>
          ))}
        </div>
      </div>
    </details>
  );
}

function levelColor(entry: LogEntry): string {
  const level =
    entry.labels.level?.toLowerCase() ??
    /"level":"(\w+)"|level=(\w+)|\s(error|warn)\s/i.exec(entry.line)?.slice(1).find(Boolean)?.toLowerCase() ??
    "";
  if (/^(error|fatal)/.test(level)) return "text-red-400";
  if (level.startsWith("warn")) return "text-amber-400";
  if (/^(debug|trace)/.test(level)) return "text-[var(--color-text-muted)]";
  return "";
}

function prettyJson(line: string): string | null {
  if (!line.startsWith("{")) return null;
  try {
    return JSON.stringify(JSON.parse(line), null, 2);
  } catch {
    return null;
  }
}
