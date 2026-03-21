import type { Metadata } from "next";
import "./globals.css";
import { Providers } from "@/components/providers";
import { HeaderShell } from "@/components/header-shell";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { authEnabled } from "@/lib/auth-enabled";
import { isReadOnlyMode } from "@/lib/runtime-config";

export const metadata: Metadata = {
  title: "PaaS Dashboard",
  description: "Heroku-like dashboard for PaaS platform",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="fr">
      <body className="min-h-screen">
        <Providers>
          <DashboardShell readOnly={isReadOnlyMode}>
            <HeaderShell authEnabled={authEnabled} readOnly={isReadOnlyMode} />
            <main className="mx-auto max-w-7xl px-4 py-6">{children}</main>
          </DashboardShell>
        </Providers>
      </body>
    </html>
  );
}
