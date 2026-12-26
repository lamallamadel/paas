"use client";

import { signIn } from "next-auth/react";
import { useState } from "react";

/* Same design as the Keycloak theme: infra/platform-auth/themes/platform-default/login/login.ftl */

const markPath = "M14 8h4M24 14v4M14 24h4M8 14v4";

function LogoMark() {
  return (
    <svg
      aria-hidden="true"
      className="h-8 w-8 text-[var(--color-primary)]"
      viewBox="0 0 32 32"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
    >
      <rect x="2" y="2" width="12" height="12" rx="2" />
      <rect x="18" y="2" width="12" height="12" rx="2" fill="var(--color-primary-highlight)" />
      <rect x="2" y="18" width="12" height="12" rx="2" fill="var(--color-primary-highlight)" />
      <rect x="18" y="18" width="12" height="12" rx="2" />
      <path d={markPath} />
    </svg>
  );
}

function Backdrop() {
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute -bottom-[220px] -right-[180px] h-[860px] w-[860px] max-w-none text-[var(--color-border)]"
      viewBox="0 0 32 32"
      fill="none"
      stroke="currentColor"
      strokeWidth="0.18"
    >
      <rect x="2" y="2" width="12" height="12" rx="2" />
      <rect x="18" y="2" width="12" height="12" rx="2" fill="currentColor" fillOpacity="0.2" />
      <rect x="2" y="18" width="12" height="12" rx="2" fill="currentColor" fillOpacity="0.2" />
      <rect x="18" y="18" width="12" height="12" rx="2" />
      <path d={markPath} />
    </svg>
  );
}

function safeCallbackUrl(value: string | null): string {
  if (!value) {
    return "/";
  }

  // Keep redirects local to the dashboard and avoid protocol-relative URLs.
  if (value.startsWith("/") && !value.startsWith("//")) {
    return value;
  }

  return "/";
}

export default function LoginPage() {
  const [loading, setLoading] = useState(false);

  async function handleLogin() {
    setLoading(true);
    const callbackUrl = safeCallbackUrl(
      new URLSearchParams(window.location.search).get("callbackUrl")
    );
    await signIn("keycloak", { callbackUrl });
  }

  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden">
      <Backdrop />

      <header className="relative flex items-center gap-3 px-5 py-7 text-[17px] font-semibold sm:px-12">
        <LogoMark />
        <span>Federal PaaS</span>
      </header>

      <main className="relative flex flex-1 items-center justify-center px-5 pb-12 pt-6">
        <div className="flex w-full max-w-[420px] flex-col gap-6 rounded-[14px] border border-[var(--color-border)] bg-[var(--color-surface)] p-6 sm:p-9">
          <div>
            <h1
              className="mb-1.5 text-[28px] font-semibold leading-tight tracking-tight"
              style={{ fontFamily: "var(--font-body)" }}
            >
              Connexion
            </h1>
            <p className="text-[15px] text-[var(--color-text-muted)]">
              Accédez à vos projets et à vos applications.
            </p>
          </div>

          <button
            type="button"
            onClick={handleLogin}
            disabled={loading}
            className="min-h-12 w-full cursor-pointer rounded-lg bg-[var(--color-primary)] px-4 text-[var(--color-text-inverse)] transition-colors hover:bg-[var(--color-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary-hover)] disabled:cursor-default disabled:opacity-60"
          >
            {/* globals.css resets the font on buttons, so the text carries its own */}
            <span className="text-[15px] font-semibold">
              {loading ? "Redirection…" : "Se connecter"}
            </span>
          </button>
        </div>
      </main>
    </div>
  );
}
