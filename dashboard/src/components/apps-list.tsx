"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { AppInfo } from "@/lib/types";
import { Search } from "lucide-react";
import { AppCard } from "./app-card";

export function AppsList({ initialApps }: { initialApps: AppInfo[] }) {
  const [apps, setApps] = useState(initialApps);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | AppInfo["status"]>("all");
  const [scopeFilter, setScopeFilter] = useState<"all" | "ingress" | "warnings" | "pinned">("all");
  const [pinnedNames, setPinnedNames] = useState<string[]>([]);
  const [pinsReady, setPinsReady] = useState(false);
  const searchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;

    const refresh = async () => {
      setLoading(true);
      try {
        const response = await fetch("/api/apps", { cache: "no-store" });
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.error || "Failed to load applications");
        }
        if (active) {
          setApps(data);
          setError(null);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to refresh applications");
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    refresh();
    const timer = window.setInterval(refresh, 10_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const stored = window.localStorage.getItem("dashboard-pins");
    if (stored) {
      setPinnedNames(JSON.parse(stored) as string[]);
    }
    setPinsReady(true);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isTyping =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target?.isContentEditable;

      if (!isTyping && event.key.toLowerCase() === "k") {
        searchRef.current?.focus();
        event.preventDefault();
        return;
      }

      if (!isTyping && event.key.toLowerCase() === "r") {
        window.location.reload();
        event.preventDefault();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const filteredApps = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    const visible = apps.filter((app) => {
      const matchesQuery =
        normalizedQuery.length === 0 ||
        app.name.toLowerCase().includes(normalizedQuery) ||
        app.namespace.toLowerCase().includes(normalizedQuery) ||
        (app.ingress?.host ?? "").toLowerCase().includes(normalizedQuery) ||
        (app.image ?? "").toLowerCase().includes(normalizedQuery);

      const matchesStatus = statusFilter === "all" || app.status === statusFilter;
      const matchesScope =
        scopeFilter === "all" ||
        (scopeFilter === "ingress" && Boolean(app.ingress?.host)) ||
        (scopeFilter === "warnings" && app.warnings.length > 0) ||
        (scopeFilter === "pinned" && pinnedNames.includes(app.name));

      return matchesQuery && matchesStatus && matchesScope;
    });

    return visible.sort((left, right) => {
      const leftPinned = pinnedNames.includes(left.name);
      const rightPinned = pinnedNames.includes(right.name);
      if (leftPinned !== rightPinned) {
        return leftPinned ? -1 : 1;
      }

      const rank = (app: AppInfo) =>
        app.status === "error" ? 0 :
        app.status === "pending" ? 1 :
        app.warnings.length > 0 ? 2 :
        app.status === "running" ? 3 :
        4;

      const byRank = rank(left) - rank(right);
      if (byRank !== 0) return byRank;

      return left.name.localeCompare(right.name);
    });
  }, [apps, pinnedNames, query, scopeFilter, statusFilter]);

  const togglePin = (name: string) => {
    setPinnedNames((current) => {
      const next = current.includes(name)
        ? current.filter((item) => item !== name)
        : [...current, name];
      window.localStorage.setItem("dashboard-pins", JSON.stringify(next));
      return next;
    });
  };

  const statusCount = {
    running: apps.filter((app) => app.status === "running").length,
    pending: apps.filter((app) => app.status === "pending").length,
    error: apps.filter((app) => app.status === "error").length,
    unknown: apps.filter((app) => app.status === "unknown").length,
  };

  return (
    <div>
      <div className="mb-4 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-sm)]">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
          <div className="space-y-3 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-[11px] uppercase tracking-[0.16em] text-[var(--color-text-muted)]">
              <span>{loading ? "Refreshing..." : "Auto-refresh every 10s"}</span>
              <span>·</span>
              <span>{filteredApps.length} visible</span>
              <span>·</span>
              <span>{apps.length} total</span>
              <span>·</span>
              <span>{pinsReady ? `${pinnedNames.length} pinned` : "loading preferences"}</span>
            </div>

            <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_180px_180px]">
              <label className="flex items-center gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2.5">
                <Search size={14} className="text-[var(--color-text-muted)]" />
                <input
                  ref={searchRef}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search by app, namespace, image or host"
                  className="w-full bg-transparent text-sm text-[var(--color-text)] placeholder:text-[var(--color-text-faint)] outline-none"
                />
              </label>

              <select
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)}
                className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2.5 text-sm"
              >
                <option value="all">All statuses</option>
                <option value="running">Running</option>
                <option value="pending">Pending</option>
                <option value="error">Error</option>
                <option value="unknown">Unknown</option>
              </select>

              <select
                value={scopeFilter}
                onChange={(event) => setScopeFilter(event.target.value as typeof scopeFilter)}
                className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2.5 text-sm"
              >
                <option value="all">All scopes</option>
                <option value="ingress">With ingress</option>
                <option value="warnings">Warnings only</option>
                <option value="pinned">Pinned only</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:w-[360px]">
            <SummaryPill label="Running" value={statusCount.running} tone="running" />
            <SummaryPill label="Pending" value={statusCount.pending} tone="pending" />
            <SummaryPill label="Error" value={statusCount.error} tone="error" />
            <SummaryPill label="Unknown" value={statusCount.unknown} tone="unknown" />
          </div>
        </div>

        <div className="mt-3 text-xs text-[var(--color-text-muted)]">
          Shortcuts: <span className="font-mono">K</span> search · <span className="font-mono">R</span> refresh
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-300">
          {error}
        </div>
      )}

      {filteredApps.length === 0 ? (
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-12 text-center">
          <p className="text-[var(--color-text-muted)]">
            No applications match the current filters. Create one from the dashboard or with{" "}
            <code className="text-sm bg-[var(--color-bg)] px-2 py-0.5 rounded">
              paas create &lt;app-name&gt;
            </code>
          </p>
        </div>
      ) : (
        <div className="grid gap-2.5">
          {filteredApps.map((app) => (
            <AppCard
              key={app.name}
              app={app}
              pinned={pinnedNames.includes(app.name)}
              onTogglePin={pinsReady ? () => togglePin(app.name) : undefined}
            />
          ))}
        </div>
      )}
    </div>
  );
}


function SummaryPill({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: "running" | "pending" | "error" | "unknown";
}) {
  const toneClass =
    tone === "running"
      ? "border-emerald-500/20 bg-emerald-500/6 text-emerald-300"
      : tone === "pending"
        ? "border-amber-500/20 bg-amber-500/8 text-amber-300"
        : tone === "error"
          ? "border-red-500/20 bg-red-500/8 text-red-300"
          : "border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text-muted)]";

  return (
    <div className={`rounded-xl border px-3 py-2 ${toneClass}`}>
      <div className="text-[10px] uppercase tracking-[0.16em]">{label}</div>
      <div className="mt-1 text-lg font-semibold text-[var(--color-text)]">{value}</div>
    </div>
  );
}
