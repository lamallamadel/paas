import { LoginButton } from "@/components/login-button";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string }>;
}) {
  const callbackUrl = (await searchParams).callbackUrl || "/";

  return (
    <div className="mx-auto max-w-3xl">
      <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-8">
        <div className="mb-3 inline-flex rounded-full border border-[var(--color-border)] px-3 py-1 text-xs text-[var(--color-text-muted)]">
          Federal Access Experience
        </div>

        <h1 className="text-2xl font-semibold">Sign in to the Federal PaaS Console</h1>

        <p className="mt-3 text-sm text-[var(--color-text-muted)]">
          Access is governed through the federated identity layer. Continue with Keycloak
          to enter the control plane with your assigned platform role and policy scope.
        </p>

        <div className="mt-6 grid gap-3 md:grid-cols-3">
          <InfoPill label="Identity" value="Keycloak / OIDC" />
          <InfoPill label="Callback" value="/api/auth/callback/keycloak" />
          <InfoPill label="Entry" value={callbackUrl} />
        </div>

        <LoginButton callbackUrl={callbackUrl} />
      </div>
    </div>
  );
}

function InfoPill({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-3">
      <div className="text-xs uppercase tracking-wide text-[var(--color-text-muted)]">
        {label}
      </div>
      <div className="mt-1 text-sm font-medium text-[var(--color-text)]">{value}</div>
    </div>
  );
}
