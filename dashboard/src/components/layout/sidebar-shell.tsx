"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { globalNav, appTabs, getAppTabHref } from "@/lib/navigation";

export function SidebarShell({
  readOnly,
}: {
  readOnly: boolean;
}) {
  const pathname = usePathname();

  const appMatch = pathname.match(/^\/apps\/([^/]+)/);
  const isAppContext = appMatch && appMatch[1] !== "new";
  const appName = isAppContext ? appMatch[1] : null;

  return (
    <aside className="hidden xl:flex xl:w-72 xl:shrink-0 xl:flex-col xl:border-r xl:border-[var(--color-border)] xl:bg-[var(--color-surface)]">
      <div className="border-b border-[var(--color-border)] p-5">
        <Link href="/" className="flex items-center gap-2 text-lg font-semibold">
          <span className="inline-block h-3 w-3 rounded-full bg-[var(--color-accent)]" />
          Federal PaaS Console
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

      <nav className="flex-1 p-4">
        {isAppContext && appName ? (
          <AppContextNav pathname={pathname} appName={appName} />
        ) : (
          <GlobalContextNav pathname={pathname} />
        )}
      </nav>

      <div className="border-t border-[var(--color-border)] p-4">
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-3">
          <div className="text-xs uppercase tracking-wide text-[var(--color-text-muted)]">
            Operator surface
          </div>
          <p className="mt-2 text-sm text-[var(--color-text-muted)]">
            Read platform reality, understand risk, and execute governed actions.
          </p>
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
              className={`block rounded-lg px-3 py-2 text-sm transition-colors ${
                active
                  ? "bg-[var(--color-accent)]/15 text-[var(--color-accent)]"
                  : "text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
              }`}
            >
              {item.label}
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
        href="/apps"
        className="flex items-center gap-1 text-sm text-[var(--color-text-muted)] hover:text-[var(--color-text)] transition-colors mb-4"
      >
        <span>&larr;</span> Back to Apps
      </Link>

      <div className="mb-4 px-3">
        <div className="font-semibold text-sm truncate">{appName}</div>
      </div>

      <div className="space-y-1">
        {appTabs.map((tab) => {
          const href = getAppTabHref(appName, tab);
          const active = pathname === href;
          return (
            <Link
              key={tab.label}
              href={href}
              className={`block rounded-lg px-3 py-2 text-sm transition-colors ${
                active
                  ? "bg-[var(--color-accent)]/15 text-[var(--color-accent)]"
                  : "text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
              }`}
            >
              {tab.label}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
