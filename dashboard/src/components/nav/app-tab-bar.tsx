"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { appTabs, getAppTabHref, getProjectAppTabHref } from "@/lib/navigation";

export function AppTabBar({ appName, projectName }: { appName: string; projectName?: string }) {
  const pathname = usePathname();

  return (
    <nav aria-label="Application" className="mb-6 flex gap-1 overflow-x-auto border-b border-[var(--color-border)]">
      {appTabs.map((tab) => {
        const href = projectName
          ? getProjectAppTabHref(projectName, appName, tab)
          : getAppTabHref(appName, tab);
        const active = pathname === href;
        return (
          <Link
            key={tab.label}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`flex items-center gap-1.5 whitespace-nowrap px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              active
                ? "border-[var(--color-accent)] text-[var(--color-text)]"
                : "border-transparent text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
            }`}
          >
            {tab.icon && <tab.icon size={14} />}
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
