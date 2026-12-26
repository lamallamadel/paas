"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiGet } from "./ui-api";

/**
 * Loads a URL, then refreshes it while the page is visible. A failed refresh keeps the last data.
 * Pass 0 as `everyMs` to load once.
 */
export function usePolled<T>(url: string, fallbackError: string, everyMs = 10_000) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const latest = useRef(0);
  const busy = useRef(false);

  const reload = useCallback(async () => {
    const current = ++latest.current;
    busy.current = true;
    setLoading(true);
    try {
      const next = await apiGet<T & { success?: boolean; error?: string }>(url, { cache: "no-store" });
      if (current !== latest.current) return;
      // The control plane reports some failures with a 200 answer.
      if (next.success === false) throw new Error(next.error);
      setData(next);
      setError(null);
    } catch (err) {
      if (current !== latest.current) return;
      setError((err instanceof Error && err.message) || fallbackError);
    } finally {
      if (current === latest.current) {
        busy.current = false;
        setLoading(false);
      }
    }
  }, [url, fallbackError]);

  useEffect(() => {
    reload();
    if (everyMs === 0) return;
    const timer = window.setInterval(() => {
      // A slow answer must arrive before the next request, or it would be ignored.
      if (document.visibilityState === "visible" && !busy.current) reload();
    }, everyMs);
    return () => window.clearInterval(timer);
  }, [reload, everyMs]);

  return { data, error, loading, reload };
}
