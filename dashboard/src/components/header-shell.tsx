"use client";

import Link from "next/link";
import { useState } from "react";
import { Search, Menu, X } from "lucide-react";
import { AuthStatus } from "./auth-status";
import { ThemeToggle } from "./theme-toggle";
import { LogoMark } from "./logo-mark";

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
            <Link href="/" className="flex items-center gap-2 font-semibold" style={{ fontFamily: 'var(--font-display)' }}>
              <LogoMark size={22} className="text-[var(--color-primary)] shrink-0" />
              <span className="text-base">Federal PaaS</span>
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
            <div className="flex items-center gap-2 rounded-lg border border-[var(--color-border)] bg-transparent px-3 py-1.5">
              <Search size={14} className="text-[var(--color-text-muted)]" />
              <input
                type="text"
                placeholder="Search objects..."
                className="w-36 bg-transparent text-sm text-[var(--color-text)] placeholder:text-[var(--color-text-faint)] outline-none"
              />
            </div>

            <div className="h-6 w-px bg-[var(--color-border)]" />

            <nav className="flex items-center gap-4 text-sm text-[var(--color-text-muted)]">
              <Link href="/" className="hover:text-[var(--color-text)] transition-colors">
                Home
              </Link>
              <Link href="/projects" className="hover:text-[var(--color-text)] transition-colors">
                Projects
              </Link>
              <Link href="/infrastructure" className="hover:text-[var(--color-text)] transition-colors">
                Infrastructure
              </Link>
            </nav>

            <div className="h-6 w-px bg-[var(--color-border)]" />

            <ThemeToggle />
            <AuthStatus enabled={authEnabled} />
          </div>

          <button
            type="button"
            onClick={() => setMobileOpen((value) => !value)}
            className="rounded-lg border border-[var(--color-border)] p-2 text-[var(--color-text-muted)] md:hidden"
            aria-expanded={mobileOpen}
            aria-label="Toggle navigation"
          >
            {mobileOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>

        {mobileOpen && (
          <div className="mt-3 space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-3 md:hidden">
            <div className="flex items-center gap-2 rounded-lg border border-[var(--color-border)] bg-transparent px-3 py-1.5">
              <Search size={14} className="text-[var(--color-text-muted)]" />
              <input
                type="text"
                placeholder="Search objects..."
                className="w-full bg-transparent text-sm text-[var(--color-text)] placeholder:text-[var(--color-text-faint)] outline-none"
              />
            </div>

            <nav className="flex flex-col gap-2 text-sm text-[var(--color-text-muted)]">
              <Link
                href="/"
                className="rounded px-2 py-2 hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
                onClick={() => setMobileOpen(false)}
              >
                Home
              </Link>
              <Link
                href="/projects"
                className="rounded px-2 py-2 hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
                onClick={() => setMobileOpen(false)}
              >
                Projects
              </Link>
              <Link
                href="/infrastructure"
                className="rounded px-2 py-2 hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
                onClick={() => setMobileOpen(false)}
              >
                Infrastructure
              </Link>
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
