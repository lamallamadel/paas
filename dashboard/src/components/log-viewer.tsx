"use client";

import { useEffect, useRef, useState } from "react";
import { apiGet } from "@/lib/ui-api";
import { secondaryButton } from "./detail";
import { panel } from "./project-list";

const MAX_LINES = 500;

/** Live output of an app, or the output of its previous container after a crash. */
export function LogViewer({ appName, previous }: { appName: string; previous: boolean }) {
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

  function toggle() {
    setStatus(following ? "En pause" : "Connexion…");
    setError(null);
    setFollowing(!following);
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
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="text-sm text-[var(--color-text-muted)]">
          {status}
        </p>
        <div className="flex gap-3">
          {!previous && (
            <button type="button" onClick={toggle} className={secondaryButton}>
              {following ? "Mettre en pause" : "Reprendre"}
            </button>
          )}
          <button type="button" onClick={download} disabled={lines.length === 0} className={secondaryButton}>
            Télécharger
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className={`px-5 py-4 text-sm [overflow-wrap:anywhere] ${panel}`}>
          {error}
        </p>
      )}
      {(lines.length > 0 || !error) && (
        <div
          ref={viewport}
          tabIndex={0}
          role="region"
          aria-label="Lignes de logs"
          onScroll={(event) => {
            const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
            atBottom.current = scrollHeight - scrollTop - clientHeight < 40;
          }}
          className="h-[520px] overflow-auto rounded-[14px] border border-[var(--color-border)] bg-[var(--color-surface)] p-5 font-mono text-[13px] leading-relaxed focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]"
        >
          {lines.length === 0 ? (
            <p className="font-sans text-sm text-[var(--color-text-muted)]">Aucune ligne pour le moment.</p>
          ) : (
            lines.map((line, index) => (
              <div key={index} className="whitespace-pre-wrap [overflow-wrap:anywhere]">
                {line}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
