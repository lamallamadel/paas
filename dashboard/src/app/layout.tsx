import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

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
        <header className="border-b border-[var(--color-border)] bg-[var(--color-surface)]">
          <div className="mx-auto max-w-6xl px-4 py-3 flex items-center justify-between">
            <Link href="/" className="flex items-center gap-2 text-lg font-semibold">
              <span className="inline-block w-3 h-3 rounded-full bg-[var(--color-accent)]" />
              PaaS Dashboard
            </Link>
            <nav className="flex items-center gap-4 text-sm text-[var(--color-text-muted)]">
              <Link href="/" className="hover:text-[var(--color-text)] transition-colors">
                Apps
              </Link>
            </nav>
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
      </body>
    </html>
  );
}
