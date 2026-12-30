"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { globalNav } from "@/lib/navigation";
import { LogoMark } from "../logo-mark";

export function SidebarShell() {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);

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
            aria-label={collapsed ? "Déplier le menu" : "Replier le menu"}
            title={collapsed ? "Déplier le menu" : "Replier le menu"}
          >
            {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
          </button>
        </div>
      </div>

      <nav aria-label="Menu principal" className="flex-1 overflow-y-auto p-4">
        <GlobalContextNav pathname={pathname} collapsed={collapsed} />
      </nav>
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
