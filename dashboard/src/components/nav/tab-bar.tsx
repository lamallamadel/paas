"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { NavItem } from "@/lib/navigation";

/** The sections of a project or of an app. `base` is the address of its overview. */
export function TabBar({ base, tabs }: { base: string; tabs: NavItem[] }) {
  const pathname = usePathname();

  return (
    <nav aria-label="Sections" className="mb-6 flex overflow-x-auto border-b border-[var(--color-border)]">
      {tabs.map(({ href, label, icon: Icon }) => {
        const active = pathname === base + href;
        return (
          <Link
            key={label}
            href={base + href}
            aria-current={active ? "page" : undefined}
            className={`flex items-center gap-1.5 whitespace-nowrap px-3 py-2 text-sm font-medium border-b-2 transition-colors ${
              active
                ? "border-[var(--color-accent)] text-[var(--color-text)]"
                : "border-transparent text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
            }`}
          >
            {Icon && <Icon size={14} />}
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
