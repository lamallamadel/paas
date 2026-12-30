import { HeaderShell } from "@/components/header-shell";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { authEnabled } from "@/lib/auth-enabled";

// The domain is only known at run time.
export const dynamic = "force-dynamic";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <DashboardShell>
      <HeaderShell authEnabled={authEnabled} domain={process.env.PAAS_DOMAIN || "dev.local"} />
      <main className="mx-auto max-w-7xl px-4 py-6">{children}</main>
    </DashboardShell>
  );
}
