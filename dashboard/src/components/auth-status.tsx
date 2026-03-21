"use client";

import { signIn, signOut, useSession } from "next-auth/react";
import { primaryRoleLabel } from "@/lib/ui-permissions";

export function AuthStatus({ enabled }: { enabled: boolean }) {
  const { data: session, status } = useSession();

  if (!enabled) return <div>Auth disabled</div>;

  if (status === "loading") return <div>Checking session...</div>;

  if (!session)
    return <button onClick={() => signIn("keycloak")}>Sign in</button>;

  const role = primaryRoleLabel(session.roles);

  return (
    <div className="flex items-center gap-3">
      <div>
        <div>{session.user?.name || "User"}</div>
        <div className="text-xs opacity-60">{role}</div>
      </div>
      <button onClick={() => signOut()}>Sign out</button>
    </div>
  );
}
