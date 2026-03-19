"use client";

import { signIn, signOut, useSession } from "next-auth/react";

export function AuthStatus({ enabled }: { enabled: boolean }) {
  const { data: session, status } = useSession();

  if (!enabled) {
    return (
      <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
        Auth disabled
      </div>
    );
  }

  if (status === "loading") {
    return (
      <div className="rounded-lg border border-[var(--color-border)] px-3 py-2 text-xs text-[var(--color-text-muted)]">
        Checking session...
      </div>
    );
  }

  if (!session) {
    return (
      <button
        onClick={() => signIn("keycloak")}
        className="rounded-lg border border-[var(--color-border)] px-3 py-2 text-sm text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] transition-colors"
      >
        Sign in
      </button>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <div className="text-right">
        <div className="text-sm font-medium text-[var(--color-text)]">
          {session.user?.name || session.user?.email || "Authenticated"}
        </div>
        <div className="text-xs text-[var(--color-text-muted)]">via Keycloak</div>
      </div>
      <button
        onClick={() => signOut()}
        className="rounded-lg border border-[var(--color-border)] px-3 py-2 text-sm text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] transition-colors"
      >
        Sign out
      </button>
    </div>
  );
}
