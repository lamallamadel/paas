"use client";

import { signIn, useSession } from "next-auth/react";
import { LogOut } from "lucide-react";
import { primaryRoleLabel } from "@/lib/ui-permissions";

export function AuthStatus({ enabled }: { enabled: boolean }) {
  const { data: session, status } = useSession();

  if (!enabled) {
    return (
      <div className="inline-flex items-center rounded-full border border-[var(--color-border)] px-2.5 py-1 text-[11px] uppercase tracking-[0.16em] text-[var(--color-text-muted)]">
        auth disabled
      </div>
    );
  }

  if (status === "loading") {
    return (
      <div className="inline-flex items-center rounded-full border border-[var(--color-border)] px-2.5 py-1 text-[11px] uppercase tracking-[0.16em] text-[var(--color-text-muted)]">
        auth loading
      </div>
    );
  }

  if (!session) {
    return (
      <button
        type="button"
        onClick={() => signIn("keycloak")}
        className="rounded-full border border-[var(--color-border)] px-3 py-2 text-xs font-medium text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)] transition-colors"
      >
        Sign in
      </button>
    );
  }

  const role = primaryRoleLabel(session.roles);
  const displayName = session.user?.name || session.user?.email || "operator";
  const email = session.user?.email || "federated session";
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || "OP";

  return (
    <div className="flex items-center gap-2">
      <div className="hidden items-center gap-3 rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-1.5 lg:flex">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--color-accent)]/15 text-[11px] font-semibold text-[var(--color-accent)]">
          {initials}
        </div>

        <div className="min-w-0 pr-1">
          <div className="truncate text-xs font-semibold text-[var(--color-text)]">
            {displayName}
          </div>
          <div className="flex items-center gap-2 text-[11px] text-[var(--color-text-muted)]">
            <span className="truncate max-w-40">{email}</span>
            <span className="inline-flex shrink-0 items-center rounded-full border border-[var(--color-border)] px-1.5 py-0.5 uppercase tracking-[0.14em]">
              {role}
            </span>
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={() => {
          window.location.href = "/api/auth/federated-logout";
        }}
        className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--color-border)] text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)] transition-colors"
        title="Sign out"
        aria-label="Sign out"
      >
        <LogOut size={14} />
      </button>
    </div>
  );
}
