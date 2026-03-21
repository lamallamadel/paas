"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

type NavItem = {
  label: string;
  href: string;
};

const navItems: NavItem[] = [
  { label: "Overview", href: "/" },
  { label: "Infrastructure", href: "/#infrastructure" },
  { label: "Control Plane", href: "/#control-plane" },
  { label: "Applications", href: "/#applications" },
];

export function SidebarShell({
  readOnly,
}: {
  readOnly: boolean;
}) {
  const pathname = usePathname();

  return (
    <aside className="hidden xl:flex xl:w-72 xl:shrink-0 xl:flex-col xl:border-r xl:border-[var(--color-border)] xl:bg-[var(--color-surface)]">
      <div className="border-b border-[var(--color-border)] p-5">
        <div className="flex items-center gap-2 text-lg font-semibold">
          <span className="inline-block h-3 w-3 rounded-full bg-[var(--color-accent)]" />
          Federal PaaS Console
        </div>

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
        <div className="mb-3 text-xs uppercase tracking-wide text-[var(--color-text-muted)]">
          Navigation
        </div>

        <div className="space-y-1">
          {navItems.map((item) => {
            const active = pathname === item.href || (item.href !== "/" && pathname === "/");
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
