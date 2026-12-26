"use client";

import { useCallback, useEffect, useState } from "react";
import { apiGet } from "./ui-api";

/** Loads a URL, then refreshes it while the page is visible. A failed refresh keeps the last data. */
export function usePolled<T>(url: string, fallbackError: string, everyMs = 10_000) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const next = await apiGet<T & { success?: boolean; error?: string }>(url, { cache: "no-store" });
      // The control plane reports some failures with a 200 answer.
      if (next.success === false) throw new Error(next.error);
      setData(next);
      setError(null);
    } catch (err) {
      setError((err instanceof Error && err.message) || fallbackError);
    }
  }, [url, fallbackError]);

  useEffect(() => {
    reload();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") reload();
    }, everyMs);
    return () => window.clearInterval(timer);
  }, [reload, everyMs]);

  return { data, error, reload };
}
