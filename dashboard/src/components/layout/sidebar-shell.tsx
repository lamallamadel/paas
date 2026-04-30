"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useSession } from "next-auth/react";
import { ArrowLeft, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import {
  globalNav,
  appTabs,
  getAppTabHref,
  projectTabs,
  getProjectTabHref,
} from "@/lib/navigation";
import { ThemeToggle } from "../theme-toggle";
import { LogoMark } from "../logo-mark";
import { primaryRoleLabel } from "@/lib/ui-permissions";

export function SidebarShell({}: {
  readOnly: boolean;
}) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const { data: session } = useSession();

  const displayName = session?.user?.name || "PaaS Admin";
  const role = primaryRoleLabel(session?.roles);
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || "PA";

  const projectMatch = pathname.match(/^\/projects\/([^/]+)/);
  const isProjectContext = projectMatch && projectMatch[1] !== "new";
  const projectName = isProjectContext ? projectMatch[1] : null;

  const appMatch = pathname.match(/^\/apps\/([^/]+)/);
  const isAppContext = appMatch && appMatch[1] !== "new";
  const appName = isAppContext ? appMatch[1] : null;

  return (
    <aside
      className={`hidden xl:flex xl:shrink-0 xl:flex-col xl:border-r xl:border-[var(--color-border)] xl:bg-[var(--color-surface)] xl:transition-all ${
        collapsed ? "xl:w-20" : "xl:w-72"
      }`}
    >
      <div className="border-b border-[var(--color-border)] p-5">
        <div className="flex items-start justify-between gap-3">
          <Link href="/" className="flex min-w-0 items-center gap-2 font-semibold" style={{ fontFamily: "var(--font-display)" }}>
            <LogoMark size={22} className="shrink-0 text-[var(--color-primary)]" />
            {!collapsed && <span className="text-sm tracking-tight">Federal PaaS</span>}
          </Link>

          <button
            type="button"
            onClick={() => setCollapsed((value) => !value)}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--color-border)] text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)] transition-colors"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
          </button>
        </div>

        {!collapsed && (
          <div className="mt-3 flex flex-wrap gap-2 text-xs text-[var(--color-text-muted)]">
            <span className="rounded-full border border-[var(--color-border)] px-2 py-1">
              federated
            </span>
          </div>
        )}
      </div>

      <nav className="flex-1 overflow-y-auto p-4">
        {isProjectContext && projectName ? (
          <ProjectContextNav pathname={pathname} projectName={projectName} collapsed={collapsed} />
        ) : isAppContext && appName ? (
          <AppContextNav pathname={pathname} appName={appName} collapsed={collapsed} />
        ) : (
          <GlobalContextNav pathname={pathname} collapsed={collapsed} />
        )}
      </nav>

      <div className="border-t border-[var(--color-border)] p-4">
        <div className={`flex items-center ${collapsed ? "justify-center" : "gap-3"}`}>
          <ThemeToggle />
          {!collapsed && (
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--color-accent)] text-xs font-semibold text-white">
                {initials}
              </div>
              <div className="min-w-0">
                <div className="truncate text-sm font-medium">{displayName}</div>
                <div className="truncate text-xs text-[var(--color-text-muted)]">{role}</div>
              </div>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}

function GlobalContextNav({
  pathname,
  collapsed,
}: {
  pathname: string;
  collapsed: boolean;
}) {
  return (
    <div>
      {!collapsed && (
        <div className="mb-3 text-xs uppercase tracking-wide text-[var(--color-text-muted)]">
          Navigation
        </div>
      )}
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
              title={collapsed ? item.label : undefined}
              className={`flex items-center rounded-lg px-3 py-2 text-sm transition-colors ${
                collapsed ? "justify-center" : "gap-2.5"
              } ${
                active
                  ? "bg-[var(--color-accent)]/15 text-[var(--color-accent)]"
                  : "text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
              }`}
            >
              {item.icon && <item.icon size={16} />}
              {!collapsed && item.label}
            </Link>
          );
        })}
      </div>
    </div>
  );
}

function ProjectContextNav({
  pathname,
  projectName,
  collapsed,
}: {
  pathname: string;
  projectName: string;
  collapsed: boolean;
}) {
  return (
    <div>
      <Link
        href="/projects"
        title="Back to Projects"
        className={`mb-4 flex items-center text-sm text-[var(--color-text-muted)] transition-colors hover:text-[var(--color-text)] ${
          collapsed ? "justify-center" : "gap-1.5"
        }`}
      >
        <ArrowLeft size={14} />
        {!collapsed && "Back to Projects"}
      </Link>

      {!collapsed && (
        <div className="mb-1 px-3">
          <div className="text-xs uppercase tracking-wide text-[var(--color-text-muted)]">
            Project
          </div>
          <div className="mt-1 flex items-center gap-2 truncate text-sm font-semibold">
            <span className="inline-block h-2 w-2 rounded-full bg-[var(--color-success)] animate-pulse" />
            {projectName}
          </div>
        </div>
      )}

      <div className="mt-4 space-y-1">
        {projectTabs.map((tab) => {
          const href = getProjectTabHref(projectName, tab);
          const active = pathname === href;
          return (
            <Link
              key={tab.label}
              href={href}
              title={collapsed ? tab.label : undefined}
              className={`flex items-center rounded-lg px-3 py-2 text-sm transition-colors ${
                collapsed ? "justify-center" : "gap-2.5"
              } ${
                active
                  ? "bg-[var(--color-accent)]/15 text-[var(--color-accent)]"
                  : "text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
              }`}
            >
              {tab.icon && <tab.icon size={16} />}
              {!collapsed && tab.label}
            </Link>
          );
        })}
      </div>
    </div>
  );
}

function AppContextNav({
  pathname,
  appName,
  collapsed,
}: {
  pathname: string;
  appName: string;
  collapsed: boolean;
}) {
  return (
    <div>
      <Link
        href="/projects"
        title="Back to Projects"
        className={`mb-4 flex items-center text-sm text-[var(--color-text-muted)] transition-colors hover:text-[var(--color-text)] ${
          collapsed ? "justify-center" : "gap-1.5"
        }`}
      >
        <ArrowLeft size={14} />
        {!collapsed && "Back to Projects"}
      </Link>

      {!collapsed && (
        <div className="mb-4 px-3">
          <div className="text-xs uppercase tracking-wide text-[var(--color-text-muted)]">
            Application
          </div>
          <div className="mt-1 truncate text-sm font-semibold">{appName}</div>
        </div>
      )}

      <div className="space-y-1">
        {appTabs.map((tab) => {
          const href = getAppTabHref(appName, tab);
          const active = pathname === href;
          return (
            <Link
              key={tab.label}
              href={href}
              title={collapsed ? tab.label : undefined}
              className={`flex items-center rounded-lg px-3 py-2 text-sm transition-colors ${
                collapsed ? "justify-center" : "gap-2.5"
              } ${
                active
                  ? "bg-[var(--color-accent)]/15 text-[var(--color-accent)]"
                  : "text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
              }`}
            >
              {tab.icon && <tab.icon size={16} />}
              {!collapsed && tab.label}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
