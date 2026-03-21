"use client";

import { signIn, signOut, useSession } from "next-auth/react";
import { primaryRoleLabel } from "@/lib/ui-permissions";

export function AuthStatus({ enabled }: { enabled: boolean }) {
  const { data: session, status } = useSession();

  if (!enabled) {
    return (
      <div className="flex items-center gap-2 text-xs text-[var(--color-text-muted)]">
        <span className="rounded-full border border-[var(--color-border)] px-2 py-1">
          auth disabled
        </span>
      </div>
    );
  }

  if (status === "loading") {
    return (
      <div className="flex items-center gap-2 text-xs text-[var(--color-text-muted)]">
        <span className="rounded-full border border-[var(--color-border)] px-2 py-1">
          auth loading
        </span>
      </div>
    );
  }

  if (!session) {
    return (
      <button
        type="button"
        onClick={() => signIn("keycloak")}
        className="rounded-lg border border-[var(--color-border)] px-3 py-2 text-xs text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] transition-colors"
      >
        Sign in
      </button>
    );
  }

  const role = primaryRoleLabel(session.roles);
  const provider = "keycloak";

  return (
    <div className="flex items-center gap-2">
      <div className="hidden items-center gap-2 lg:flex">
        <span className="rounded-full border border-[var(--color-border)] px-2 py-1 text-xs text-[var(--color-text-muted)]">
          {provider}
        </span>
        <span className="rounded-full border border-[var(--color-border)] px-2 py-1 text-xs text-[var(--color-text-muted)]">
          {role}
        </span>
      </div>

      <div className="hidden text-right md:block">
        <div className="text-xs font-medium text-[var(--color-text)]">
          {session.user?.name || session.user?.email || "operator"}
        </div>
        <div className="text-xs text-[var(--color-text-muted)]">
          {session.user?.email || "federated session"}
        </div>
      </div>

      <button
        type="button"
        onClick={() => signOut()}
        className="rounded-lg border border-[var(--color-border)] px-3 py-2 text-xs text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] transition-colors"
      >
        Sign out
      </button>
    </div>
  );
}
