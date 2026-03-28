import { HeaderShell } from "@/components/header-shell";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { authEnabled } from "@/lib/auth-enabled";
import { isReadOnlyMode } from "@/lib/runtime-config";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <DashboardShell readOnly={isReadOnlyMode}>
      <HeaderShell authEnabled={authEnabled} readOnly={isReadOnlyMode} />
      <main className="mx-auto max-w-7xl px-4 py-6">{children}</main>
    </DashboardShell>
  );
}
