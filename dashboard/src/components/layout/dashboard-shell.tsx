import { SidebarShell } from "./sidebar-shell";

export function DashboardShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[var(--color-bg)] xl:flex">
      <SidebarShell />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
