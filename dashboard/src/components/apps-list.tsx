"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { appHealth, type HealthState } from "@/lib/project-health";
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
  emptyTitle = "Aucune application",
  emptyMessage = "Créez une première application pour la voir ici.",
  loadingMessage = "Lecture des applications…",
  pinStorageKey = "dashboard-pins",
  showCreateAction = true,
}: AppsListProps = {}) {
  const [apps, setApps] = useState<AppInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | HealthState>("all");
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
      setError(err instanceof Error ? err.message : "Les applications n’ont pas pu être chargées.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    refresh(true);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") refresh(false);
    }, 30_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadApps]);

  useEffect(() => {
    const stored = window.localStorage.getItem(pinStorageKey);
    try {
      if (stored) setPinnedNames(JSON.parse(stored) as string[]);
    } catch {
      // Unreadable preferences are ignored.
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

      // Keep the shortcuts of the browser, such as Ctrl+R.
      if (event.ctrlKey || event.metaKey || event.altKey) return;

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

      const matchesStatus = statusFilter === "all" || appHealth(app).state === statusFilter;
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
        ({ error: 0, pending: 1, unknown: 2, running: app.warnings.length > 0 ? 2 : 3, idle: 4 })[appHealth(app).state];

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
    running: apps.filter((app) => appHealth(app).state === "running").length,
    pending: apps.filter((app) => appHealth(app).state === "pending").length,
    error: apps.filter((app) => appHealth(app).state === "error").length,
    idle: apps.filter((app) => ["idle", "unknown"].includes(appHealth(app).state)).length,
  };

  if (loading) return <LoadingPanel message={loadingMessage} />;
  if (error && apps.length === 0) return <ErrorPanel message={error} onRetry={() => refresh(true)} />;

  return (
    <div className="animate-in fade-in duration-500">
      <div className="mb-4 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-sm)]">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
          <div className="space-y-3 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-[11px] uppercase tracking-[0.16em] text-[var(--color-text-muted)]">
              <span>{refreshing ? "Actualisation…" : "Actualisé toutes les 30 s"}</span>
              <span>·</span>
              <span>{filteredApps.length} affichées</span>
              <span>·</span>
              <span>{apps.length} au total</span>
              <span>·</span>
              <span>{pinsReady ? `${pinnedNames.length} épinglées` : "…"}</span>
            </div>

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_180px_180px]">
              <label className="flex items-center gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2.5">
                <Search size={14} className="text-[var(--color-text-muted)]" />
                <input
                  ref={searchRef}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  aria-label="Rechercher une application"
                  placeholder="Nom, image ou adresse"
                  className="w-full bg-transparent text-sm text-[var(--color-text)] placeholder:text-[var(--color-text-faint)] outline-none"
                />
              </label>

              <select
                aria-label="Filtrer par état"
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)}
                className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2.5 text-sm"
              >
                <option value="all">Tous les états</option>
                <option value="running">En ligne</option>
                <option value="pending">En attente</option>
                <option value="error">En erreur</option>
                <option value="unknown">Inconnu</option>
                <option value="idle">Non déployé</option>
              </select>

              <select
                aria-label="Filtrer les applications"
                value={scopeFilter}
                onChange={(event) => setScopeFilter(event.target.value as typeof scopeFilter)}
                className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2.5 text-sm"
              >
                <option value="all">Toutes</option>
                <option value="ingress">Avec une adresse publique</option>
                <option value="warnings">Avec avertissement</option>
                <option value="pinned">Épinglées</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:w-[440px]">
            <SummaryPill label="En ligne" value={statusCount.running} tone="running" />
            <SummaryPill label="En attente" value={statusCount.pending} tone="pending" />
            <SummaryPill label="En erreur" value={statusCount.error} tone="error" />
            <SummaryPill label="Autres" value={statusCount.idle} tone="unknown" />
          </div>
        </div>

        <div className="mt-3 text-xs text-[var(--color-text-muted)]">
          Raccourcis : <span className="font-mono">K</span> rechercher · <span className="font-mono">R</span> actualiser
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          La dernière actualisation a échoué : {error}
        </div>
      )}

      {filteredApps.length === 0 ? (
        <EmptyState
          icon={<Rocket className="h-10 w-10 text-[var(--color-text-muted)] opacity-50" />}
          title={apps.length === 0 ? emptyTitle : "Aucun résultat"}
          message={
            apps.length === 0
              ? emptyMessage
              : "Modifiez la recherche ou les filtres."
          }
          action={
            apps.length === 0 && showCreateAction && createHref && (
              <Link
                href={createHref}
                className="inline-flex items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-2 text-sm font-medium hover:bg-[var(--color-surface-hover)] transition-colors"
              >
                Nouvelle application
              </Link>
            )
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-2.5">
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
