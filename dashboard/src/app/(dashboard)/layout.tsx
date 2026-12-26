import { DashboardShell } from "@/components/layout/dashboard-shell";
import { authEnabled } from "@/lib/auth-enabled";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <DashboardShell authEnabled={authEnabled}>{children}</DashboardShell>;
}
