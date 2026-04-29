"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import { Search, Menu, X } from "lucide-react";
import { AuthStatus } from "./auth-status";
import { ThemeToggle } from "./theme-toggle";
import { LogoMark } from "./logo-mark";
import {
  globalNav,
  appTabs,
  getAppTabHref,
  projectTabs,
  getProjectTabHref,
} from "@/lib/navigation";

export function HeaderShell({
  authEnabled,
  readOnly = false,
}: {
  authEnabled: boolean;
  readOnly?: boolean;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname();

  const projectMatch = pathname.match(/^\/projects\/([^/]+)/);
  const isProjectContext = projectMatch && projectMatch[1] !== "new";
  const projectName = isProjectContext ? projectMatch[1] : null;

  const appMatch = pathname.match(/^\/apps\/([^/]+)/);
  const isAppContext = appMatch && appMatch[1] !== "new";
  const appName = isAppContext ? appMatch[1] : null;

  const mobileContext = useMemo(() => {
    if (isProjectContext && projectName) {
      return {
        label: `Project · ${projectName}`,
        items: projectTabs.map((tab) => ({
          label: tab.label,
          href: getProjectTabHref(projectName, tab),
          icon: tab.icon,
        })),
      };
    }

    if (isAppContext && appName) {
      return {
        label: `Application · ${appName}`,
        items: appTabs.map((tab) => ({
          label: tab.label,
          href: getAppTabHref(appName, tab),
          icon: tab.icon,
        })),
      };
    }

    return {
      label: "Navigation",
      items: globalNav,
    };
  }, [appName, isAppContext, isProjectContext, projectName]);

  return (
    <header className="border-b border-[var(--color-border)] bg-[var(--color-surface)]/95 backdrop-blur">
      <div className="mx-auto max-w-7xl px-4 py-3">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <Link href="/" className="flex items-center gap-2 font-semibold" style={{ fontFamily: "var(--font-display)" }}>
              <LogoMark size={22} className="shrink-0 text-[var(--color-primary)]" />
              <span className="text-base">Federal PaaS</span>
            </Link>

            <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-[var(--color-text-muted)]">
              <span className="uppercase tracking-[0.16em] text-[var(--color-text-faint)]">
                Federated Control Plane
              </span>
              <span>env: dev</span>
              <span
                className={`rounded-full border px-2 py-0.5 ${
                  readOnly
                    ? "border-amber-500/30 text-amber-300"
                    : "border-emerald-500/30 text-emerald-300"
                }`}
              >
                {readOnly ? "readonly" : "governed-write"}
              </span>
              <span>auth: {authEnabled ? "keycloak" : "disabled"}</span>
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

            <nav className="flex items-center gap-5 text-sm text-[var(--color-text-muted)]">
              <Link href="/" className="transition-colors hover:text-[var(--color-text)]">
                Home
              </Link>
              <Link href="/projects" className="transition-colors hover:text-[var(--color-text)]">
                Projects
              </Link>
              <Link href="/infrastructure" className="transition-colors hover:text-[var(--color-text)]">
                Infrastructure
              </Link>
            </nav>

            <ThemeToggle />
            <AuthStatus enabled={authEnabled} />
          </div>

          <button
            type="button"
            onClick={() => setMobileOpen((value) => !value)}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-muted)] md:hidden"
            aria-expanded={mobileOpen}
            aria-label="Toggle navigation"
          >
            {mobileOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>

        {mobileOpen && (
          <div className="mt-3 space-y-4 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-sm)] md:hidden">
            <div className="flex items-center gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2">
              <Search size={14} className="text-[var(--color-text-muted)]" />
              <input
                type="text"
                placeholder="Search objects..."
                className="w-full bg-transparent text-sm text-[var(--color-text)] placeholder:text-[var(--color-text-faint)] outline-none"
              />
            </div>

            <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] p-3">
              <div className="mb-3 text-[11px] uppercase tracking-[0.16em] text-[var(--color-text-muted)]">
                {mobileContext.label}
              </div>
              <nav className="space-y-1">
                {mobileContext.items.map((item) => {
                  const active =
                    item.href === "/"
                      ? pathname === "/"
                      : pathname === item.href || pathname.startsWith(`${item.href}/`);

                  return (
                    <Link
                      key={item.label}
                      href={item.href}
                      className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm transition-colors ${
                        active
                          ? "bg-[var(--color-accent)]/15 text-[var(--color-accent)]"
                          : "text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
                      }`}
                      onClick={() => setMobileOpen(false)}
                    >
                      {item.icon && <item.icon size={16} />}
                      {item.label}
                    </Link>
                  );
                })}
              </nav>
            </div>

            <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] p-3">
              <div className="mb-3 text-[11px] uppercase tracking-[0.16em] text-[var(--color-text-muted)]">
                Session
              </div>
              <div className="flex items-center justify-between gap-3">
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
