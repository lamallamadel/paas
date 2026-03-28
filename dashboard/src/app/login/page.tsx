"use client";

import { signIn } from "next-auth/react";
import { useState } from "react";

export default function LoginPage() {
  const [loading, setLoading] = useState(false);

  async function handleLogin() {
    setLoading(true);
    await signIn("keycloak", { callbackUrl: "/" });
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--color-bg)]">
      <div className="w-full max-w-md rounded-xl border bg-[var(--color-surface)] p-6 space-y-6">

        {/* Header */}
        <div>
          <h1 className="text-xl font-semibold">Federal PaaS Console</h1>
          <p className="text-sm text-[var(--color-text-muted)] mt-1">
            Authenticate to access the federated control plane
          </p>
        </div>

        {/* Identity */}
        <div className="space-y-3">
          <button
            onClick={handleLogin}
            disabled={loading}
            className="w-full rounded-lg bg-[var(--color-accent)] text-white py-2 font-medium"
          >
            {loading ? "Redirecting..." : "Continue with Identity Provider"}
          </button>
        </div>

        {/* Info */}
        <div className="text-xs text-[var(--color-text-muted)]">
          Secure authentication via Keycloak (OIDC)
        </div>

      </div>
    </div>
  );
}
