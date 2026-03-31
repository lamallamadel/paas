import type { NextAuthOptions, Session } from "next-auth";
import type { JWT } from "next-auth/jwt";
import { authEnabled } from "./auth-enabled";

type KeycloakToken = {
  realm_access?: {
    roles?: string[];
  };
  resource_access?: Record<string, { roles?: string[] }>;
};

type RoleJWT = JWT & {
  roles?: string[];
};

type RoleSession = Session & {
  roles?: string[];
};

const externalIssuer = process.env.KEYCLOAK_ISSUER!;
const internalIssuer = process.env.KEYCLOAK_INTERNAL_ISSUER || externalIssuer;

const keycloakProvider = () => ({
  id: "keycloak",
  name: "Keycloak",
  type: "oauth" as const,
  clientId: process.env.KEYCLOAK_CLIENT_ID!,
  clientSecret: process.env.KEYCLOAK_CLIENT_SECRET!,
  authorization: {
    url: `${externalIssuer}/protocol/openid-connect/auth`,
    params: { scope: "openid email profile" },
  },
  token: `${internalIssuer}/protocol/openid-connect/token`,
  userinfo: `${internalIssuer}/protocol/openid-connect/userinfo`,
  jwks_endpoint: `${internalIssuer}/protocol/openid-connect/certs`,
  issuer: externalIssuer,
  idToken: true,
  checks: ["pkce", "state"] as ("pkce" | "state")[],
  profile(profile: { sub: string; name?: string; email?: string; preferred_username?: string }) {
    return {
      id: profile.sub,
      name: profile.name ?? profile.preferred_username,
      email: profile.email,
    };
  },
});

export const authOptions: NextAuthOptions = {
  providers: authEnabled ? [keycloakProvider()] : [],

  session: {
    strategy: "jwt",
  },

  callbacks: {
    async jwt({ token, account, profile }) {
      const roleToken = token as RoleJWT;

      if (account) {
        // Try profile (userinfo) first, then fall back to decoded ID token
        const kc = profile as KeycloakToken | undefined;
        let realmRoles = kc?.realm_access?.roles ?? [];
        let resourceRoles = Object.values(kc?.resource_access ?? {}).flatMap(
          (r) => r.roles ?? []
        );

        // Keycloak puts realm_access in the ID token, not always in userinfo
        console.log("[RBAC DEBUG] account.id_token type:", typeof account.id_token, "first100:", String(account.id_token).substring(0, 100), "dots:", String(account.id_token).split(".").length);
        if (realmRoles.length === 0 && account.id_token) {
          try {
            const payload = JSON.parse(
              Buffer.from(account.id_token.split(".")[1], "base64url").toString()
            ) as KeycloakToken;
            console.log("[RBAC DEBUG] id_token payload:", JSON.stringify(Object.keys(payload)), "realm_access:", JSON.stringify(payload.realm_access), "resource_access:", JSON.stringify(payload.resource_access));
            realmRoles = payload.realm_access?.roles ?? [];
            resourceRoles = Object.values(payload.resource_access ?? {}).flatMap(
              (r) => r.roles ?? []
            );
          } catch (err) { console.log("[RBAC DEBUG] id_token decode error:", err); }
        }

        roleToken.roles = Array.from(new Set([...realmRoles, ...resourceRoles]));
        console.log("[RBAC DEBUG] jwt callback: realmRoles =", realmRoles, "resourceRoles =", resourceRoles, "final =", roleToken.roles, "profile.realm_access =", kc?.realm_access, "had id_token =", !!account.id_token);
      }

      return roleToken;
    },

    async session({ session, token }) {
      const roleSession = session as RoleSession;
      const roleToken = token as RoleJWT;

      if (roleToken.roles) {
        roleSession.roles = roleToken.roles;
      }

      return roleSession;
    },
  },

  secret: process.env.NEXTAUTH_SECRET,
};
