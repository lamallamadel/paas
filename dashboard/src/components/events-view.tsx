"use client";

import { useEffect, useRef, useState } from "react";
import type { AppEvent } from "@/lib/types";

export function EventsView({ appName }: { appName: string }) {
  const [events, setEvents] = useState<AppEvent[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const prevRef = useRef<string>("");

  useEffect(() => {
    let active = true;

    const refresh = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const response = await fetch(`/api/apps/${appName}/events`, { cache: "no-store" });
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.error || "Failed to load events");
        }
        if (active) {
          const json = JSON.stringify(data);
          if (json !== prevRef.current) {
            prevRef.current = json;
            setEvents(data.events ?? []);
            setWarnings(data.warnings ?? []);
          }
          setError(null);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to load events");
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    refresh();
    const timer = window.setInterval(refresh, 15_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [appName]);

  return (
    <div>
      {error && (
        <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300 shadow-[var(--shadow-sm)]">
          {error}
        </div>
      )}

      {warnings.map((warning) => (
        <div
          key={warning}
          className="mb-4 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-300 shadow-[var(--shadow-sm)]"
        >
          {warning}
        </div>
      ))}

      <div className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-sm)]">
        <div className="border-b border-[var(--color-border)] px-4 py-3 text-sm text-[var(--color-text-muted)]">
          {loading ? "Loading events..." : `Auto-refresh every 15s · ${events.length} event(s)`}
        </div>
        <div className="overflow-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-[var(--color-bg)] text-[var(--color-text-muted)]">
              <tr>
                <th className="px-4 py-3 text-left font-medium">Time</th>
                <th className="px-4 py-3 text-left font-medium">Type</th>
                <th className="px-4 py-3 text-left font-medium">Reason</th>
                <th className="px-4 py-3 text-left font-medium">Object</th>
                <th className="px-4 py-3 text-left font-medium">Message</th>
              </tr>
            </thead>
            <tbody>
              {events.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-4 py-8 text-center text-[var(--color-text-muted)]"
                  >
                    No events available.
                  </td>
                </tr>
              ) : (
                events.map((event, index) => (
                  <tr
                    key={`${event.lastTimestamp}-${event.reason}-${index}`}
                    className="align-top border-t border-[var(--color-border)] hover:bg-[var(--color-bg)]/60"
                  >
                    <td className="px-4 py-3 text-[var(--color-text-muted)]">
                      {event.lastTimestamp ?? "—"}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${
                          event.type === "Warning"
                            ? "border-amber-500/20 bg-amber-500/15 text-amber-300"
                            : "border-emerald-500/20 bg-emerald-500/15 text-emerald-300"
                        }`}
                      >
                        {event.type ?? "Normal"}
                      </span>
                    </td>
                    <td className="px-4 py-3">{event.reason ?? "—"}</td>
                    <td className="px-4 py-3 text-[var(--color-text-muted)]">
                      {event.involvedObject?.kind ?? "?"}/{event.involvedObject?.name ?? "?"}
                    </td>
                    <td className="px-4 py-3">{event.message ?? "—"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
