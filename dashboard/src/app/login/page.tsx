import { LoginButton } from "@/components/login-button";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string }>;
}) {
  const callbackUrl = (await searchParams).callbackUrl || "/";

  return (
    <div className="mx-auto max-w-lg">
      <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-8">
        <h1 className="text-2xl font-semibold">Sign in</h1>
        <p className="mt-3 text-sm text-[var(--color-text-muted)]">
          Authenticate with Keycloak to access the dashboard.
        </p>
        <LoginButton callbackUrl={callbackUrl} />
      </div>
    </div>
  );
}
