"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { AppInfo } from "@/lib/types";
import { AppCard } from "./app-card";

export function AppsList({ initialApps }: { initialApps: AppInfo[] }) {
  const [apps, setApps] = useState(initialApps);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | AppInfo["status"]>("all");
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
        (app.ingress?.host ?? "").toLowerCase().includes(normalizedQuery);
      const matchesStatus = statusFilter === "all" || app.status === statusFilter;
      return matchesQuery && matchesStatus;
    });

    return visible.sort((left, right) => {
      const leftPinned = pinnedNames.includes(left.name);
      const rightPinned = pinnedNames.includes(right.name);
      if (leftPinned !== rightPinned) {
        return leftPinned ? -1 : 1;
      }
      return left.name.localeCompare(right.name);
    });
  }, [apps, pinnedNames, query, statusFilter]);

  const togglePin = (name: string) => {
    setPinnedNames((current) => {
      const next = current.includes(name)
        ? current.filter((item) => item !== name)
        : [...current, name];
      window.localStorage.setItem("dashboard-pins", JSON.stringify(next));
      return next;
    });
  };

  return (
    <div>
      <div className="mb-4 text-xs text-[var(--color-text-muted)]">
        {loading ? "Refreshing..." : "Auto-refresh every 10s"}
      </div>

      <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_auto]">
        <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
          <input
            ref={searchRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search by app, namespace or host (shortcut: K)"
            className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm"
          />
          <select
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)}
            className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm"
          >
            <option value="all">All statuses</option>
            <option value="running">Running</option>
            <option value="pending">Pending</option>
            <option value="error">Error</option>
            <option value="unknown">Unknown</option>
          </select>
        </div>
        <div className="self-center text-xs text-[var(--color-text-muted)]">
          {pinsReady ? `${pinnedNames.length} pinned · shortcut: R refresh` : "Loading preferences..."}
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
        <div className="grid gap-3">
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
