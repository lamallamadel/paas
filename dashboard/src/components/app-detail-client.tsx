"use client";

import React, { useEffect, useState, useCallback } from "react";
import type { AppInfo } from "@/lib/types";
import { AppOverview } from "./app-overview";
import { LoadingPanel, ErrorPanel } from "./ui-state";
import { apiGet } from "@/lib/ui-api";

export function AppDetailClient({ 
  name, 
  readOnly = false 
}: { 
  name: string; 
  readOnly?: boolean;
}) {
  const [app, setApp] = useState<AppInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchApp = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiGet<AppInfo>(`/api/apps/${name}`);
      setApp(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load application details");
    } finally {
      setLoading(false);
    }
  }, [name]);

  useEffect(() => {
    fetchApp();
  }, [fetchApp]);

  if (loading) return <LoadingPanel message={`Fetching ${name} details...`} />;
  if (error) return <ErrorPanel message={error} onRetry={fetchApp} />;
  if (!app) return null;

  return <AppOverview initialApp={app} readOnly={readOnly} />;
}
