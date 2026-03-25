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

      if (account && profile) {
        const kc = profile as KeycloakToken;

        const realmRoles = kc.realm_access?.roles ?? [];
        const resourceRoles = Object.values(kc.resource_access ?? {}).flatMap(
          (r) => r.roles ?? []
        );

        roleToken.roles = Array.from(new Set([...realmRoles, ...resourceRoles]));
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
