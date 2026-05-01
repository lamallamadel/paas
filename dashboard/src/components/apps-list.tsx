"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { AppInfo } from "@/lib/types";
import { Search, Rocket } from "lucide-react";
import { AppCard } from "./app-card";
import { apiGet } from "@/lib/ui-api";
import { LoadingPanel, ErrorPanel, EmptyState } from "./ui-state";

type AppsListProps = {
  loadApps?: () => Promise<AppInfo[]>;
  createHref?: string | null;
  getAppHref?: (app: AppInfo) => string;
  emptyTitle?: string;
  emptyMessage?: string;
  loadingMessage?: string;
  pinStorageKey?: string;
  showCreateAction?: boolean;
};

export function AppsList({
  loadApps,
  createHref = "/projects",
  getAppHref,
  emptyTitle = "No applications discovered",
  emptyMessage = "Create your first application contract to see it here and manage its lifecycle.",
  loadingMessage = "Discovering applications...",
  pinStorageKey = "dashboard-pins",
  showCreateAction = true,
}: AppsListProps = {}) {
  const [apps, setApps] = useState<AppInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | AppInfo["status"]>("all");
  const [scopeFilter, setScopeFilter] = useState<"all" | "ingress" | "warnings" | "pinned">("all");
  const [pinnedNames, setPinnedNames] = useState<string[]>([]);
  const [pinsReady, setPinsReady] = useState(false);
  const searchRef = useRef<HTMLInputElement | null>(null);

  const refresh = async (isInitial = false) => {
    if (isInitial) setLoading(true);
    else setRefreshing(true);

    try {
      const data = loadApps ? await loadApps() : await apiGet<AppInfo[]>("/api/apps");
      setApps(data || []);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load applications");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    refresh(true);
    const timer = window.setInterval(() => refresh(false), 15_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadApps]);

  useEffect(() => {
    const stored = window.localStorage.getItem(pinStorageKey);
    if (stored) {
      setPinnedNames(JSON.parse(stored) as string[]);
    }
    setPinsReady(true);
  }, [pinStorageKey]);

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
        refresh(false);
        event.preventDefault();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
      if (leftPinned !== rightPinned) return leftPinned ? -1 : 1;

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
      window.localStorage.setItem(pinStorageKey, JSON.stringify(next));
      return next;
    });
  };

  const statusCount = {
    running: apps.filter((app) => app.status === "running").length,
    pending: apps.filter((app) => app.status === "pending").length,
    error: apps.filter((app) => app.status === "error").length,
    unknown: apps.filter((app) => app.status === "unknown").length,
  };

  if (loading) return <LoadingPanel message={loadingMessage} />;
  if (error && apps.length === 0) return <ErrorPanel message={error} onRetry={() => refresh(true)} />;

  return (
    <div className="animate-in fade-in duration-500">
      <div className="mb-4 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-sm)]">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
          <div className="space-y-3 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-[11px] uppercase tracking-[0.16em] text-[var(--color-text-muted)]">
              <span>{refreshing ? "Refreshing..." : "Auto-refresh every 15s"}</span>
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
        <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          Background refresh failed: {error}
        </div>
      )}

      {filteredApps.length === 0 ? (
        <EmptyState
          icon={<Rocket className="h-10 w-10 text-[var(--color-text-muted)] opacity-50" />}
          title={apps.length === 0 ? emptyTitle : "No results match filters"}
          message={
            apps.length === 0
              ? emptyMessage
              : "Try adjusting your search query or filters to find the application you are looking for."
          }
          action={
            apps.length === 0 && showCreateAction && createHref && (
              <Link
                href={createHref}
                className="inline-flex items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-2 text-sm font-medium hover:bg-[var(--color-surface-hover)] transition-colors"
              >
                Create App
              </Link>
            )
          }
        />
      ) : (
        <div className="grid gap-2.5">
          {filteredApps.map((app) => (
            <AppCard
              key={app.name}
              app={app}
              href={getAppHref ? getAppHref(app) : undefined}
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
