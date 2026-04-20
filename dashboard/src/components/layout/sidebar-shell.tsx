"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import {
  globalNav,
  appTabs,
  getAppTabHref,
  projectTabs,
  getProjectTabHref,
} from "@/lib/navigation";
import { ThemeToggle } from "../theme-toggle";
import { LogoMark } from "../logo-mark";

export function SidebarShell({
  readOnly,
}: {
  readOnly: boolean;
}) {
  const pathname = usePathname();

  const projectMatch = pathname.match(/^\/projects\/([^/]+)/);
  const isProjectContext = projectMatch && projectMatch[1] !== "new";
  const projectName = isProjectContext ? projectMatch[1] : null;

  const appMatch = pathname.match(/^\/apps\/([^/]+)/);
  const isAppContext = appMatch && appMatch[1] !== "new";
  const appName = isAppContext ? appMatch[1] : null;

  return (
    <aside className="hidden xl:flex xl:w-72 xl:shrink-0 xl:flex-col xl:border-r xl:border-[var(--color-border)] xl:bg-[var(--color-surface)]">
      <div className="border-b border-[var(--color-border)] p-5">
        <Link href="/" className="flex items-center gap-2 font-semibold" style={{ fontFamily: 'var(--font-display)' }}>
          <LogoMark size={22} className="text-[var(--color-primary)] shrink-0" />
          <span className="text-sm tracking-tight">Federal PaaS</span>
        </Link>

        <div className="mt-3 flex flex-wrap gap-2 text-xs text-[var(--color-text-muted)]">
          <span className="rounded-full border border-[var(--color-border)] px-2 py-1">
            federated
          </span>
          <span
            className={`rounded-full border px-2 py-1 ${
              readOnly
                ? "border-amber-500/30 text-amber-300"
                : "border-emerald-500/30 text-emerald-300"
            }`}
          >
            {readOnly ? "readonly" : "governed-write"}
          </span>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto p-4">
        {isProjectContext && projectName ? (
          <ProjectContextNav pathname={pathname} projectName={projectName} />
        ) : isAppContext && appName ? (
          <AppContextNav pathname={pathname} appName={appName} />
        ) : (
          <GlobalContextNav pathname={pathname} />
        )}
      </nav>

      <div className="border-t border-[var(--color-border)] p-4">
        <div className="flex items-center gap-3">
          <ThemeToggle />
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--color-accent)] text-xs font-semibold text-white">
              FA
            </div>
            <div className="min-w-0">
              <div className="text-sm font-medium truncate">Fed Admin</div>
              <div className="text-xs text-[var(--color-text-muted)] truncate">Platform Operator</div>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}

function GlobalContextNav({ pathname }: { pathname: string }) {
  return (
    <div>
      <div className="mb-3 text-xs uppercase tracking-wide text-[var(--color-text-muted)]">
        Navigation
      </div>
      <div className="space-y-1">
        {globalNav.map((item) => {
          const active =
            item.href === "/"
              ? pathname === "/"
              : pathname.startsWith(item.href);
          return (
            <Link
              key={item.label}
              href={item.href}
              className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors ${
                active
                  ? "bg-[var(--color-accent)]/15 text-[var(--color-accent)]"
                  : "text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
              }`}
            >
              {item.icon && <item.icon size={16} />}
              {item.label}
            </Link>
          );
        })}
      </div>
    </div>
  );
}

function ProjectContextNav({ pathname, projectName }: { pathname: string; projectName: string }) {
  return (
    <div>
      <Link
        href="/projects"
        className="flex items-center gap-1.5 text-sm text-[var(--color-text-muted)] hover:text-[var(--color-text)] transition-colors mb-4"
      >
        <ArrowLeft size={14} /> Back to Projects
      </Link>

      <div className="mb-1 px-3">
        <div className="text-xs uppercase tracking-wide text-[var(--color-text-muted)]">
          Project
        </div>
        <div className="mt-1 font-semibold text-sm truncate flex items-center gap-2">
          <span className="inline-block h-2 w-2 rounded-full bg-[var(--color-success)] animate-pulse" />
          {projectName}
        </div>
      </div>

      <div className="mt-4 space-y-1">
        {projectTabs.map((tab) => {
          const href = getProjectTabHref(projectName, tab);
          const active = pathname === href;
          return (
            <Link
              key={tab.label}
              href={href}
              className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors ${
                active
                  ? "bg-[var(--color-accent)]/15 text-[var(--color-accent)]"
                  : "text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
              }`}
            >
              {tab.icon && <tab.icon size={16} />}
              {tab.label}
            </Link>
          );
        })}
      </div>
    </div>
  );
}

function AppContextNav({ pathname, appName }: { pathname: string; appName: string }) {
  return (
    <div>
      <Link
        href="/projects"
        className="flex items-center gap-1.5 text-sm text-[var(--color-text-muted)] hover:text-[var(--color-text)] transition-colors mb-4"
      >
        <ArrowLeft size={14} /> Back to Projects
      </Link>

      <div className="mb-4 px-3">
        <div className="text-xs uppercase tracking-wide text-[var(--color-text-muted)]">
          Application
        </div>
        <div className="mt-1 font-semibold text-sm truncate">{appName}</div>
      </div>

      <div className="space-y-1">
        {appTabs.map((tab) => {
          const href = getAppTabHref(appName, tab);
          const active = pathname === href;
          return (
            <Link
              key={tab.label}
              href={href}
              className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors ${
                active
                  ? "bg-[var(--color-accent)]/15 text-[var(--color-accent)]"
                  : "text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
              }`}
            >
              {tab.icon && <tab.icon size={16} />}
              {tab.label}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
