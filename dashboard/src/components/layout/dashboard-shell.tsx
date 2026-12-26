import { HeaderShell } from "../header-shell";
import { SidebarShell } from "./sidebar-shell";

export function DashboardShell({
  children,
  authEnabled,
}: {
  children: React.ReactNode;
  authEnabled: boolean;
}) {
  return (
    <div className="min-h-screen bg-[var(--color-bg)] lg:flex">
      <SidebarShell authEnabled={authEnabled} />
      <div className="min-w-0 flex-1">
        <HeaderShell authEnabled={authEnabled} />
        <main className="mx-auto max-w-7xl px-4 py-6 lg:px-10 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
