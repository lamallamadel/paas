import type { NextAuthOptions, Session } from "next-auth";
import type { JWT } from "next-auth/jwt";
import KeycloakProvider from "next-auth/providers/keycloak";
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

export const authOptions: NextAuthOptions = {
  providers: authEnabled
    ? [
        KeycloakProvider({
          issuer: process.env.KEYCLOAK_ISSUER!,
          clientId: process.env.KEYCLOAK_CLIENT_ID!,
          clientSecret: process.env.KEYCLOAK_CLIENT_SECRET!,
        }),
      ]
    : [],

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
