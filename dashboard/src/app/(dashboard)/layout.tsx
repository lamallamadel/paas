import { HeaderShell } from "@/components/header-shell";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { authEnabled } from "@/lib/auth-enabled";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <DashboardShell>
      <HeaderShell authEnabled={authEnabled} />
      <main className="mx-auto max-w-7xl px-4 py-6">{children}</main>
    </DashboardShell>
  );
}
