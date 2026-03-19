"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import type { AppEvent } from "@/lib/types";

export default function EventsPage() {
  const params = useParams();
  const name = params.name as string;
  const [events, setEvents] = useState<AppEvent[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const refresh = async () => {
      try {
        const response = await fetch(`/api/apps/${name}/events`, { cache: "no-store" });
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.error || "Failed to load events");
        }
        if (active) {
          setEvents(data.events ?? []);
          setWarnings(data.warnings ?? []);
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
  }, [name]);

  return (
    <div>
      <div className="flex items-center gap-2 text-sm text-[var(--color-text-muted)] mb-4">
        <Link href="/" className="hover:text-[var(--color-text)] transition-colors">
          Apps
        </Link>
        <span>/</span>
        <Link
          href={`/apps/${name}`}
          className="hover:text-[var(--color-text)] transition-colors"
        >
          {name}
        </Link>
        <span>/</span>
        <span className="text-[var(--color-text)]">Events</span>
      </div>

      <div className="flex gap-1 border-b border-[var(--color-border)] mb-6">
        <Tab href={`/apps/${name}`} label="Overview" />
        <Tab href={`/apps/${name}/logs`} label="Logs" />
        <Tab href={`/apps/${name}/events`} label="Events" active />
        <Tab href={`/apps/${name}/manifests`} label="Manifests" />
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {warnings.map((warning) => (
        <div
          key={warning}
          className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-300"
        >
          {warning}
        </div>
      ))}

      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] overflow-hidden">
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
                    className="border-t border-[var(--color-border)] align-top"
                  >
                    <td className="px-4 py-3 text-[var(--color-text-muted)]">
                      {event.lastTimestamp ?? "—"}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
                          event.type === "Warning"
                            ? "bg-amber-500/15 text-amber-300"
                            : "bg-emerald-500/15 text-emerald-300"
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

function Tab({
  href,
  label,
  active,
}: {
  href: string;
  label: string;
  active?: boolean;
}) {
  return (
    <Link
      href={href}
      className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
        active
          ? "border-[var(--color-accent)] text-[var(--color-text)]"
          : "border-transparent text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
      }`}
    >
      {label}
    </Link>
  );
}
