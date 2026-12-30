"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Search, Menu, X } from "lucide-react";
import { AuthStatus } from "./auth-status";
import { ThemeToggle } from "./theme-toggle";
import { LogoMark } from "./logo-mark";
import {
  globalNav,
  appTabs,
  getProjectAppTabHref,
  navContext,
  projectTabs,
  getProjectTabHref,
} from "@/lib/navigation";

export function HeaderShell({
  authEnabled,
  domain,
}: {
  authEnabled: boolean;
  domain: string;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname();

  const { project: projectName, app: appName } = navContext(pathname);

  const mobileContext = useMemo(() => {
    if (projectName && appName) {
      return {
        label: `Application · ${appName}`,
        items: appTabs.map((tab) => ({
          label: tab.label,
          href: getProjectAppTabHref(projectName, appName, tab),
          icon: tab.icon,
        })),
      };
    }

    if (projectName) {
      return {
        label: `Projet · ${projectName}`,
        items: projectTabs.map((tab) => ({
          label: tab.label,
          href: getProjectTabHref(projectName, tab),
          icon: tab.icon,
        })),
      };
    }

    return {
      label: "Navigation",
      items: globalNav,
    };
  }, [appName, projectName]);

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
                Plan de contrôle fédéré
              </span>
              <span>domaine : {domain}</span>
              <span>connexion : {authEnabled ? "keycloak" : "désactivée"}</span>
            </div>
          </div>

          <div className="hidden items-center gap-3 md:flex">
            <SearchBox className="rounded-lg bg-transparent py-1.5" inputClassName="w-36" />

            <div className="h-6 w-px bg-[var(--color-border)]" />

            <nav className="flex items-center gap-5 text-sm text-[var(--color-text-muted)]">
              {globalNav.map((item) => (
                <Link key={item.href} href={item.href} className="transition-colors hover:text-[var(--color-text)]">
                  {item.label}
                </Link>
              ))}
            </nav>

            <ThemeToggle />
            <AuthStatus enabled={authEnabled} />
          </div>

          <button
            type="button"
            onClick={() => setMobileOpen((value) => !value)}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-muted)] md:hidden"
            aria-expanded={mobileOpen}
            aria-label={mobileOpen ? "Fermer le menu" : "Ouvrir le menu"}
          >
            {mobileOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>

        {mobileOpen && (
          <div className="mt-3 space-y-4 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-sm)] md:hidden">
            <SearchBox
              className="rounded-xl bg-[var(--color-bg)] py-2"
              inputClassName="w-full"
              onSearch={() => setMobileOpen(false)}
            />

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

/** Looks for a project or an app by its name, on the page of the projects. */
function SearchBox({
  className,
  inputClassName,
  onSearch,
}: {
  className: string;
  inputClassName: string;
  onSearch?: () => void;
}) {
  const router = useRouter();
  return (
    <form
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        const query = String(new FormData(event.currentTarget).get("q") ?? "").trim();
        router.push(query ? `/projects?q=${encodeURIComponent(query)}` : "/projects");
        onSearch?.();
      }}
      className={`flex items-center gap-2 border border-[var(--color-border)] px-3 ${className}`}
    >
      <Search aria-hidden="true" size={14} className="text-[var(--color-text-muted)]" />
      <input
        type="search"
        name="q"
        aria-label="Chercher un projet ou une application"
        placeholder="Projet, application…"
        className={`bg-transparent text-sm text-[var(--color-text)] placeholder:text-[var(--color-text-faint)] outline-none ${inputClassName}`}
      />
    </form>
  );
}
