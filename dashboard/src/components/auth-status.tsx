"use client";

import { signIn, useSession } from "next-auth/react";
import { LogOut } from "lucide-react";
import { primaryRoleLabel } from "@/lib/ui-permissions";

export function AuthStatus({ enabled, compact = false }: { enabled: boolean; compact?: boolean }) {
  const { data: session, status } = useSession();

  if (!enabled || status === "loading") {
    if (compact) return null;
    return (
      <span className="text-[13px] text-[var(--color-text-muted)]">
        {enabled ? "Session…" : "Sans authentification"}
      </span>
    );
  }

  if (!session) {
    return (
      <button
        type="button"
        onClick={() => signIn("keycloak")}
        className="min-h-9 cursor-pointer rounded-lg border border-[var(--color-border)] px-3 text-[13px] font-medium transition-colors hover:bg-[var(--color-surface-hover)]"
      >
        Se connecter
      </button>
    );
  }

  return (
    <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
      {!compact && (
        <div className="min-w-0">
          <div className="truncate text-sm font-medium">{session.user?.name || "Utilisateur"}</div>
          <div className="truncate text-[13px] text-[var(--color-text-muted)]">{primaryRoleLabel(session.roles)}</div>
        </div>
      )}
      <button
        type="button"
        onClick={() => {
          window.location.href = "/api/auth/federated-logout";
        }}
        className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
        title="Se déconnecter"
        aria-label="Se déconnecter"
      >
        <LogOut size={16} />
      </button>
    </div>
  );
}
