"use client";

import { SidebarShell } from "./sidebar-shell";

export function DashboardShell({
  children,
  readOnly = false,
}: {
  children: React.ReactNode;
  readOnly?: boolean;
}) {
  return (
    <div className="min-h-screen bg-[var(--color-bg)] xl:flex">
      <SidebarShell readOnly={readOnly} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
