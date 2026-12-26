"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { AuthStatus } from "../auth-status";
import { LogoMark } from "../logo-mark";
import { ShellNav } from "../nav/shell-nav";
import { ThemeToggle } from "../theme-toggle";

export function SidebarShell({ authEnabled }: { authEnabled: boolean }) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const toggleLabel = collapsed ? "Déplier le menu" : "Replier le menu";

  return (
    <aside
      className={`sticky top-0 hidden h-screen shrink-0 flex-col border-r border-[var(--color-border)] lg:flex ${
        collapsed ? "w-20" : "w-60"
      }`}
    >
      <div className={`flex items-center gap-3 px-5 py-6 ${collapsed ? "flex-col" : "justify-between"}`}>
        <Link href="/" className="flex min-w-0 items-center gap-3 text-[15px] font-semibold" aria-label="Federal PaaS, accueil">
          <LogoMark size={26} className="shrink-0 text-[var(--color-primary)]" />
          {!collapsed && <span>Federal PaaS</span>}
        </Link>
        <button
          type="button"
          onClick={() => setCollapsed((value) => !value)}
          className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
          aria-expanded={!collapsed}
          aria-label={toggleLabel}
          title={toggleLabel}
        >
          {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-3 pb-4">
        <ShellNav pathname={pathname} collapsed={collapsed} />
      </div>

      <div
        className={`flex items-center gap-2 border-t border-[var(--color-border)] px-4 py-4 ${
          collapsed ? "flex-col" : "justify-between"
        }`}
      >
        <AuthStatus enabled={authEnabled} compact={collapsed} />
        <ThemeToggle />
      </div>
    </aside>
  );
}
