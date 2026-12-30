"use client";

import React from "react";
import { AlertCircle, Loader2, Inbox, RefreshCw } from "lucide-react";

interface LoadingPanelProps {
  message?: string;
  className?: string;
}

export function LoadingPanel({ message = "Chargement…", className = "" }: LoadingPanelProps) {
  return (
    <div className={`flex min-h-[200px] flex-col items-center justify-center space-y-4 p-8 ${className}`}>
      <Loader2 className="h-8 w-8 animate-spin text-[var(--color-primary)]" />
      <p className="text-sm text-[var(--color-text-muted)] animate-pulse">{message}</p>
    </div>
  );
}

interface ErrorPanelProps {
  title?: string;
  message: string;
  onRetry?: () => void;
  className?: string;
}

export function ErrorPanel({ 
  title = "Un problème est survenu", 
  message, 
  onRetry, 
  className = "" 
}: ErrorPanelProps) {
  return (
    <div className={`rounded-2xl border border-red-500/20 bg-red-500/5 p-8 text-center shadow-sm ${className}`}>
      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-500/10">
        <AlertCircle className="h-6 w-6 text-red-500" />
      </div>
      <h3 className="mb-2 text-lg font-semibold text-red-200">{title}</h3>
      <p className="mx-auto max-w-md text-sm text-red-400/80 [overflow-wrap:anywhere]">{message}</p>
      {onRetry && (
        <button
          onClick={onRetry}
          className="mt-6 inline-flex cursor-pointer items-center gap-2 rounded-lg bg-red-500/10 px-4 py-2 text-sm font-medium text-red-400 transition-colors hover:bg-red-500/20"
        >
          <RefreshCw className="h-4 w-4" />
          Réessayer
        </button>
      )}
    </div>
  );
}

interface EmptyStateProps {
  title?: string;
  message: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}

export function EmptyState({
  title = "Aucun élément",
  message,
  icon = <Inbox className="h-8 w-8 text-[var(--color-text-muted)]" />,
  action,
  className = ""
}: EmptyStateProps) {
  return (
    <div className={`flex min-h-[300px] flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--color-border)] p-12 text-center ${className}`}>
      <div className="mb-4">{icon}</div>
      <h3 className="mb-2 text-lg font-semibold text-[var(--color-text)]">{title}</h3>
      <p className="mx-auto max-w-xs text-sm text-[var(--color-text-muted)]">{message}</p>
      {action && <div className="mt-8">{action}</div>}
    </div>
  );
}
