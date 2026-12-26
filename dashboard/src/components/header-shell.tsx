"use client";

import Link from "next/link";
import { useState } from "react";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { AuthStatus } from "./auth-status";
import { LogoMark } from "./logo-mark";
import { ShellNav } from "./nav/shell-nav";
import { ThemeToggle } from "./theme-toggle";

/** Top bar for small screens. Large screens use the sidebar. */
export function HeaderShell({ authEnabled }: { authEnabled: boolean }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  return (
    <header className="border-b border-[var(--color-border)] px-4 py-3 lg:hidden">
      <div className="flex items-center justify-between gap-4">
        <Link href="/" className="flex items-center gap-3 text-[15px] font-semibold">
          <LogoMark size={26} className="shrink-0 text-[var(--color-primary)]" />
          Federal PaaS
        </Link>
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg border border-[var(--color-border)]"
          aria-expanded={open}
          aria-label={open ? "Fermer le menu" : "Ouvrir le menu"}
        >
          {open ? <X size={18} /> : <Menu size={18} />}
        </button>
      </div>

      {open && (
        <div className="pt-4">
          <ShellNav pathname={pathname} onNavigate={() => setOpen(false)} />
          <div className="mt-4 flex items-center justify-between gap-3 border-t border-[var(--color-border)] px-1 pt-4">
            <AuthStatus enabled={authEnabled} />
            <ThemeToggle />
          </div>
        </div>
      )}
    </header>
  );
}
