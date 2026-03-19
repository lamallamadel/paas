"use client";

import { useEffect, useState } from "react";
import type { AppInfo } from "@/lib/types";
import { AppCard } from "./app-card";

export function AppsList({ initialApps }: { initialApps: AppInfo[] }) {
  const [apps, setApps] = useState(initialApps);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

    const timer = window.setInterval(refresh, 10_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  return (
    <div>
      <div className="mb-4 text-xs text-[var(--color-text-muted)]">
        {loading ? "Refreshing..." : "Auto-refresh every 10s"}
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-300">
          {error}
        </div>
      )}

      {apps.length === 0 ? (
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-12 text-center">
          <p className="text-[var(--color-text-muted)]">
            No applications found. Create one from the dashboard or with{" "}
            <code className="text-sm bg-[var(--color-bg)] px-2 py-0.5 rounded">
              paas create &lt;app-name&gt;
            </code>
          </p>
        </div>
      ) : (
        <div className="grid gap-3">
          {apps.map((app) => (
            <AppCard key={app.name} app={app} />
          ))}
        </div>
      )}
    </div>
  );
}
