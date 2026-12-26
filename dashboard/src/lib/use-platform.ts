"use client";

import { useCallback, useEffect, useState } from "react";
import { PLATFORM_MODULES, type PlatformModule, type PlatformModuleName } from "./platform";
import { apiGet } from "./ui-api";

export type PlatformState = Partial<Record<PlatformModuleName, PlatformModule>>;

const STATUSES = ["ok", "warn", "error", "unknown"];

async function loadModule(name: PlatformModuleName): Promise<PlatformModule> {
  try {
    const loaded = await apiGet<PlatformModule>(`/api/platform/${name}`, { cache: "no-store" });
    return STATUSES.includes(loaded.status) ? loaded : { ...loaded, status: "unknown" };
  } catch (err) {
    // No answer says nothing about the component itself.
    return { status: "unknown", warnings: [err instanceof Error ? err.message : "request failed"] };
  }
}

/** A component is missing from the result until its first answer. */
export function usePlatform(everyMs = 15_000): { modules: PlatformState; reload: () => Promise<void> } {
  const [modules, setModules] = useState<PlatformState>({});

  const reload = useCallback(async () => {
    await Promise.all(
      PLATFORM_MODULES.map(async ({ name }) => {
        const loaded = await loadModule(name);
        setModules((current) => ({ ...current, [name]: loaded }));
      })
    );
  }, []);

  useEffect(() => {
    let busy = false;
    const refresh = async () => {
      if (busy) return;
      busy = true;
      await reload();
      busy = false;
    };
    refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, everyMs);
    return () => window.clearInterval(timer);
  }, [reload, everyMs]);

  return { modules, reload };
}
