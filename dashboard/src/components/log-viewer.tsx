"use client";

import { useEffect, useMemo, useRef, useState } from "react";

type Mode = "live" | "paused" | "previous";

export function LogViewer({ appName }: { appName: string }) {
  const [mode, setMode] = useState<Mode>("live");
  const [lines, setLines] = useState<string[]>([]);
  const [status, setStatus] = useState("Connecting...");
  const [error, setError] = useState<string | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (mode !== "live") {
      return;
    }

    const source = new EventSource(`/api/apps/${appName}/logs?follow=true`);
    setStatus("Streaming live logs");
    setError(null);

    source.addEventListener("line", (event) => {
      const payload = JSON.parse((event as MessageEvent).data) as { line: string };
      setLines((current) => [...current.slice(-499), payload.line]);
    });

    source.addEventListener("error", (event) => {
      const payload = JSON.parse((event as MessageEvent).data) as { message: string };
      setError(payload.message);
      setStatus("Streaming error");
    });

    source.addEventListener("done", () => {
      setStatus("Stream closed");
    });

    return () => {
      source.close();
    };
  }, [appName, mode]);

  useEffect(() => {
    if (mode === "live" || mode === "paused") {
      return;
    }

    let active = true;
    setStatus("Loading previous logs...");
    setError(null);

    fetch(`/api/apps/${appName}/logs?previous=true`, { cache: "no-store" })
      .then((response) => response.json())
      .then((data) => {
        if (!active) {
          return;
        }
        if (!("output" in data)) {
          throw new Error(data.error || "Failed to load previous logs");
        }
        setLines(data.output ? data.output.split(/\r?\n/) : []);
        setStatus("Showing previous logs");
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to load previous logs");
          setStatus("Previous logs unavailable");
        }
      });

    return () => {
      active = false;
    };
  }, [appName, mode]);

  useEffect(() => {
    if (!viewportRef.current || mode !== "live") {
      return;
    }
    viewportRef.current.scrollTop = viewportRef.current.scrollHeight;
  }, [lines, mode]);

  const joinedLogs = useMemo(() => lines.join("\n"), [lines]);

  const downloadLogs = () => {
    const blob = new Blob([joinedLogs], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${appName}-${mode}-logs.txt`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold">Logs</h2>
          <p className="text-xs text-[var(--color-text-muted)]">{status}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => {
              setLines([]);
              setMode("live");
            }}
            className={buttonClass(mode === "live")}
          >
            Live
          </button>
          <button onClick={() => setMode("paused")} className={buttonClass(mode === "paused")}>
            Pause
          </button>
          <button
            onClick={() => {
              setLines([]);
              setMode("previous");
            }}
            className={buttonClass(mode === "previous")}
          >
            Previous
          </button>
          <button onClick={downloadLogs} className={buttonClass(false)}>
            Download
          </button>
        </div>
      </div>

      {error && (
        <div className="border-b border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      <div
        ref={viewportRef}
        className="h-[520px] overflow-auto bg-[var(--color-bg)] px-4 py-4 font-mono text-sm leading-relaxed"
      >
        {lines.length === 0 ? (
          <p className="text-[var(--color-text-muted)]">No logs loaded yet.</p>
        ) : (
          lines.map((line, index) => (
            <div key={`${index}-${line.slice(0, 20)}`} className="whitespace-pre-wrap break-all">
              {line}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function buttonClass(active: boolean) {
  return `px-3 py-1.5 text-sm rounded-lg border transition-colors ${
    active
      ? "border-[var(--color-accent)] bg-[var(--color-accent)]/15 text-[var(--color-accent)]"
      : "border-[var(--color-border)] text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
  }`;
}
