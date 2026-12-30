"use client";

import { useEffect, useRef, useState } from "react";
import { apiGet } from "@/lib/ui-api";

const MAX_LINES = 500;

/** Live output of an app, or the output of its previous container after a crash. */
export function LogViewer({ appName }: { appName: string }) {
  const [previous, setPrevious] = useState(false);
  const [lines, setLines] = useState<string[]>([]);
  const [following, setFollowing] = useState(true);
  const [status, setStatus] = useState("Connexion…");
  const [error, setError] = useState<string | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);

  useEffect(() => {
    if (previous || !following) return;
    const source = new EventSource(`/api/apps/${appName}/logs?follow=true`);

    source.onopen = () => {
      // Each connection starts with the latest lines again.
      setLines([]);
      setError(null);
      setStatus("En direct");
    };
    source.addEventListener("line", (event) => {
      const { line } = JSON.parse((event as MessageEvent).data) as { line: string };
      setLines((current) => [...current.slice(1 - MAX_LINES), line]);
    });
    source.addEventListener("error", (event) => {
      // The server sends "error" with a message. The browser fires it without data when the connection drops.
      const data = (event as MessageEvent).data as string | undefined;
      if (data) {
        source.close();
        setError((JSON.parse(data) as { message: string }).message);
        setStatus("Interrompu");
        setFollowing(false);
      } else if (source.readyState === EventSource.CLOSED) {
        setError("Les logs en direct ne sont pas disponibles.");
        setStatus("Interrompu");
        setFollowing(false);
      } else {
        setStatus("Reconnexion…");
      }
    });
    source.addEventListener("done", () => {
      // Close now: the browser would otherwise report a dropped connection and reconnect.
      source.close();
      setStatus("Terminé");
      setFollowing(false);
    });
    return () => source.close();
  }, [appName, previous, following]);

  useEffect(() => {
    if (!previous) return;
    let active = true;
    apiGet<{ output?: string }>(`/api/apps/${appName}/logs?previous=true`, { cache: "no-store" })
      .then(({ output }) => {
        if (!active) return;
        setLines(output ? output.split(/\r?\n/) : []);
        setStatus("Dernière sortie du conteneur précédent");
      })
      .catch((err) => {
        if (!active) return;
        setError((err instanceof Error && err.message) || "Les logs précédents ne sont pas disponibles.");
        setStatus("Indisponible");
      });
    return () => {
      active = false;
    };
  }, [appName, previous]);

  // Follow new lines, unless the reader scrolled up.
  useEffect(() => {
    if (viewport.current && atBottom.current) viewport.current.scrollTop = viewport.current.scrollHeight;
  }, [lines]);

  function show(mode: "live" | "paused" | "previous") {
    setError(null);
    if (mode === "previous" && !previous) setLines([]);
    setPrevious(mode === "previous");
    setFollowing(mode === "live");
    setStatus(mode === "live" ? "Connexion…" : mode === "paused" ? "En pause" : "Lecture…");
  }

  function download() {
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${appName}${previous ? "-precedent" : ""}.log`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-sm)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold">Logs</h2>
          <p role="status" className="text-xs text-[var(--color-text-muted)]">
            {status}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" aria-pressed={!previous && following} onClick={() => show("live")} className={buttonClass(!previous && following)}>
            En direct
          </button>
          <button type="button" aria-pressed={!previous && !following} disabled={previous} onClick={() => show("paused")} className={buttonClass(!previous && !following)}>
            Pause
          </button>
          <button
            type="button"
            aria-pressed={previous}
            onClick={() => show("previous")}
            title="Utile après un redémarrage : la sortie du conteneur qui s’est arrêté."
            className={buttonClass(previous)}
          >
            Conteneur précédent
          </button>
          <button type="button" onClick={download} disabled={lines.length === 0} className={buttonClass(false)}>
            Télécharger
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="border-b border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-300 [overflow-wrap:anywhere]">
          {error}
        </div>
      )}

      <div
        ref={viewport}
        tabIndex={0}
        role="region"
        aria-label="Lignes de logs"
        onScroll={(event) => {
          const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
          atBottom.current = scrollHeight - scrollTop - clientHeight < 40;
        }}
        className="h-[520px] overflow-auto bg-[var(--color-bg)] px-4 py-4 font-mono text-sm leading-relaxed"
      >
        {lines.length === 0 ? (
          <p className="text-[var(--color-text-muted)]">Aucune ligne pour le moment.</p>
        ) : (
          lines.map((line, index) => (
            <div key={index} className="whitespace-pre-wrap [overflow-wrap:anywhere]">
              {line}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function buttonClass(active: boolean) {
  return `cursor-pointer rounded-lg border px-3 py-1.5 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
    active
      ? "border-[var(--color-accent)] bg-[var(--color-accent)]/15 text-[var(--color-accent)]"
      : "border-[var(--color-border)] text-[var(--color-text-muted)] enabled:hover:bg-[var(--color-surface-hover)] enabled:hover:text-[var(--color-text)]"
  }`;
}
