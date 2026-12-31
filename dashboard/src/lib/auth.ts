import type { NextAuthOptions, Session } from "next-auth";
import type { JWT } from "next-auth/jwt";
import { authEnabled } from "./auth-enabled";
import { SESSION_MAX_AGE } from "./session-age";

type KeycloakToken = {
  preferred_username?: string;
  realm_access?: {
    roles?: string[];
  };
  resource_access?: Record<string, { roles?: string[] }>;
};

type RoleJWT = JWT & {
  roles?: string[];
  login?: string;
  idToken?: string;
  loginAt?: number;
};

type RoleSession = Session & {
  roles?: string[];
};

const externalIssuer = process.env.KEYCLOAK_ISSUER!;
const internalIssuer = process.env.KEYCLOAK_INTERNAL_ISSUER || externalIssuer;
const nextAuthUrl = process.env.NEXTAUTH_URL || "";
const useSecureCookies = nextAuthUrl.startsWith("https://");
const cookiePrefix = useSecureCookies ? "__Secure-" : "";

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

  useSecureCookies,

  cookies: {
    state: {
      name: `${cookiePrefix}next-auth.state`,
      options: {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: useSecureCookies,
      },
    },
    pkceCodeVerifier: {
      name: `${cookiePrefix}next-auth.pkce.code_verifier`,
      options: {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: useSecureCookies,
      },
    },
    callbackUrl: {
      name: `${cookiePrefix}next-auth.callback-url`,
      options: {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: useSecureCookies,
      },
    },
    csrfToken: {
      name: `${cookiePrefix}next-auth.csrf-token`,
      options: {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: useSecureCookies,
      },
    },
    sessionToken: {
      name: `${cookiePrefix}next-auth.session-token`,
      options: {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: useSecureCookies,
      },
    },
  },

  session: {
    strategy: "jwt",
    maxAge: SESSION_MAX_AGE,
  },

  callbacks: {
    async jwt({ token, account, profile }) {
      const roleToken = token as RoleJWT;

      if (account) {
        roleToken.loginAt = Math.floor(Date.now() / 1000);
        // Try profile (userinfo) first, then fall back to decoded ID token
        const kc = profile as KeycloakToken | undefined;
        roleToken.login = kc?.preferred_username;
        let realmRoles = kc?.realm_access?.roles ?? [];
        let resourceRoles = Object.values(kc?.resource_access ?? {}).flatMap(
          (r) => r.roles ?? []
        );

        // Keycloak puts realm_access in the ID token, not always in userinfo
        if (realmRoles.length === 0 && account.id_token) {
          try {
            const payload = JSON.parse(
              Buffer.from(account.id_token.split(".")[1], "base64url").toString()
            ) as KeycloakToken;
            realmRoles = payload.realm_access?.roles ?? [];
            resourceRoles = Object.values(payload.resource_access ?? {}).flatMap(
              (r) => r.roles ?? []
            );
          } catch { /* ignore malformed token */ }
        }

        roleToken.roles = Array.from(new Set([...realmRoles, ...resourceRoles]));

        if (account.id_token) {
          roleToken.idToken = account.id_token;
        }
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
