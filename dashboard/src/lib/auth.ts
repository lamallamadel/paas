import type { NextAuthOptions } from "next-auth";
import KeycloakProvider from "next-auth/providers/keycloak";
import { authEnabled } from "./auth-enabled";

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
  secret: process.env.NEXTAUTH_SECRET,
};
