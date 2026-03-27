"use client";

import Link from "next/link";
import { useState } from "react";
import { AuthStatus } from "./auth-status";
import { ThemeToggle } from "./theme-toggle";

export function HeaderShell({
  authEnabled,
  readOnly,
}: {
  authEnabled: boolean;
  readOnly: boolean;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header className="border-b border-[var(--color-border)] bg-[var(--color-surface)]/95 backdrop-blur">
      <div className="mx-auto max-w-7xl px-4 py-3">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <Link href="/" className="flex items-center gap-2 text-lg font-semibold">
              <span className="inline-block h-3 w-3 rounded-full bg-[var(--color-accent)]" />
              Federal PaaS Console
            </Link>

            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--color-text-muted)]">
              <span className="rounded-full border border-[var(--color-border)] px-2 py-0.5">
                Federated Control Plane
              </span>
              <span className="rounded-full border border-[var(--color-border)] px-2 py-0.5">
                env: dev
              </span>
              <span
                className={`rounded-full border px-2 py-0.5 ${
                  readOnly
                    ? "border-amber-500/30 text-amber-300"
                    : "border-emerald-500/30 text-emerald-300"
                }`}
              >
                mode: {readOnly ? "readonly" : "governed-write"}
              </span>
              <span className="rounded-full border border-[var(--color-border)] px-2 py-0.5">
                auth: {authEnabled ? "keycloak" : "disabled"}
              </span>
            </div>
          </div>

          <div className="hidden items-center gap-3 md:flex">
            <nav className="flex items-center gap-4 text-sm text-[var(--color-text-muted)]">
              <Link href="/" className="hover:text-[var(--color-text)] transition-colors">
                Home
              </Link>
              <Link href="/apps" className="hover:text-[var(--color-text)] transition-colors">
                Apps
              </Link>
              <Link href="/infrastructure" className="hover:text-[var(--color-text)] transition-colors">
                Infrastructure
              </Link>
              {!readOnly && (
                <Link
                  href="/apps/new"
                  className="hover:text-[var(--color-text)] transition-colors"
                >
                  Create
                </Link>
              )}
            </nav>

            <div className="h-6 w-px bg-[var(--color-border)]" />

            <ThemeToggle />
            <AuthStatus enabled={authEnabled} />
          </div>

          <button
            type="button"
            onClick={() => setMobileOpen((value) => !value)}
            className="rounded-lg border border-[var(--color-border)] px-3 py-2 text-sm text-[var(--color-text-muted)] md:hidden"
            aria-expanded={mobileOpen}
            aria-label="Toggle navigation"
          >
            {mobileOpen ? "Close" : "Menu"}
          </button>
        </div>

        {mobileOpen && (
          <div className="mt-3 space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-3 md:hidden">
            <nav className="flex flex-col gap-2 text-sm text-[var(--color-text-muted)]">
              <Link
                href="/"
                className="rounded px-2 py-2 hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
                onClick={() => setMobileOpen(false)}
              >
                Home
              </Link>
              <Link
                href="/apps"
                className="rounded px-2 py-2 hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
                onClick={() => setMobileOpen(false)}
              >
                Apps
              </Link>
              <Link
                href="/infrastructure"
                className="rounded px-2 py-2 hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
                onClick={() => setMobileOpen(false)}
              >
                Infrastructure
              </Link>
              {!readOnly && (
                <Link
                  href="/apps/new"
                  className="rounded px-2 py-2 hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
                  onClick={() => setMobileOpen(false)}
                >
                  Create
                </Link>
              )}
            </nav>

            <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
              <div className="mb-2 text-xs uppercase tracking-wide text-[var(--color-text-muted)]">
                Operator identity
              </div>
              <div className="flex flex-col gap-3">
                <ThemeToggle />
                <AuthStatus enabled={authEnabled} />
              </div>
            </div>
          </div>
        )}
      </div>
    </header>
  );
}
