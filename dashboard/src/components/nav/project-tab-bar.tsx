"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { projectTabs, getProjectTabHref } from "@/lib/navigation";

export function ProjectTabBar({ projectName }: { projectName: string }) {
  const pathname = usePathname();

  return (
    <div className="flex gap-1 border-b border-[var(--color-border)] mb-6">
      {projectTabs.map((tab) => {
        const href = getProjectTabHref(projectName, tab);
        const active = pathname === href;
        return (
          <Link
            key={tab.label}
            href={href}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              active
                ? "border-[var(--color-accent)] text-[var(--color-text)]"
                : "border-transparent text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
            }`}
          >
            {tab.label}
          </Link>
        );
      })}
    </div>
  );
}
