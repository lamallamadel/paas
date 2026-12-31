import { createPublicKey, createVerify } from "crypto";
import { getPermissionsForRoles, normalizeRoles } from "./permissions";

type JwtHeader = {
  alg?: string;
  kid?: string;
  typ?: string;
};

type KeycloakJwtPayload = {
  iss?: string;
  sub?: string;
  name?: string;
  email?: string;
  preferred_username?: string;
  exp?: number;
  nbf?: number;
  aud?: string | string[];
  azp?: string;
  realm_access?: {
    roles?: string[];
  };
  resource_access?: Record<string, { roles?: string[] }>;
};

type Jwk = {
  kid?: string;
  kty?: string;
  alg?: string;
  use?: string;
  n?: string;
  e?: string;
};

type Jwks = {
  keys?: Jwk[];
};

let jwksCache: { expiresAt: number; keys: Jwk[] } | null = null;

function getAuthorizationBearer(header: string | null): string | null {
  if (!header) {
    return null;
  }

  const [scheme, token] = header.split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token) {
    return null;
  }

  return token.trim();
}

function decodeBase64UrlJson<T>(value: string): T | null {
  try {
    return JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as T;
  } catch {
    return null;
  }
}

async function fetchJwks(): Promise<Jwk[]> {
  const now = Date.now();
  if (jwksCache && jwksCache.expiresAt > now) {
    return jwksCache.keys;
  }

  const externalIssuer = process.env.KEYCLOAK_ISSUER;
  const internalIssuer = process.env.KEYCLOAK_INTERNAL_ISSUER || externalIssuer;

  if (!internalIssuer) {
    return [];
  }

  const response = await fetch(`${internalIssuer}/protocol/openid-connect/certs`, {
    cache: "no-store",
  });

  if (!response.ok) {
    return [];
  }

  const jwks = (await response.json()) as Jwks;
  const keys = jwks.keys ?? [];
  jwksCache = {
    keys,
    expiresAt: now + 5 * 60 * 1000,
  };
  return keys;
}

function verifyRs256(
  signingInput: string,
  signaturePart: string,
  jwk: Jwk
): boolean {
  try {
    const publicKey = createPublicKey({
      key: jwk as Record<string, unknown>,
      format: "jwk",
    });
    const verifier = createVerify("RSA-SHA256");
    verifier.update(signingInput);
    verifier.end();
    return verifier.verify(publicKey, Buffer.from(signaturePart, "base64url"));
  } catch {
    return false;
  }
}

function validatePayload(payload: KeycloakJwtPayload): boolean {
  const expectedIssuer = process.env.KEYCLOAK_ISSUER;
  if (!expectedIssuer || payload.iss !== expectedIssuer) {
    return false;
  }

  const allowedClients = (process.env.PAAS_OIDC_ALLOWED_CLIENTS || "paas-cli")
    .split(",")
    .map((client) => client.trim())
    .filter(Boolean);

  if (allowedClients.length > 0) {
    const audiences = Array.isArray(payload.aud)
      ? payload.aud
      : payload.aud
        ? [payload.aud]
        : [];

    const presentedClients = new Set([
      ...(payload.azp ? [payload.azp] : []),
      ...audiences,
    ]);

    if (!allowedClients.some((client) => presentedClients.has(client))) {
      return false;
    }
  }

  const now = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== "number" || payload.exp <= now) {
    return false;
  }

  if (typeof payload.nbf === "number" && payload.nbf > now + 60) {
    return false;
  }

  return true;
}

export async function getKeycloakBearerIdentity(header: string | null) {
  const token = getAuthorizationBearer(header);
  if (!token) {
    return null;
  }

  const parts = token.split(".");
  if (parts.length !== 3) {
    return null;
  }

  const [encodedHeader, encodedPayload, encodedSignature] = parts;
  const headerPayload = decodeBase64UrlJson<JwtHeader>(encodedHeader);
  const payload = decodeBase64UrlJson<KeycloakJwtPayload>(encodedPayload);

  if (!headerPayload || !payload || headerPayload.alg !== "RS256" || !headerPayload.kid) {
    return null;
  }

  if (!validatePayload(payload)) {
    return null;
  }

  const keys = await fetchJwks();
  const jwk = keys.find((key) => key.kid === headerPayload.kid);
  if (!jwk) {
    return null;
  }

  if (!verifyRs256(`${encodedHeader}.${encodedPayload}`, encodedSignature, jwk)) {
    return null;
  }

  const realmRoles = payload.realm_access?.roles ?? [];
  const resourceRoles = Object.values(payload.resource_access ?? {}).flatMap(
    (resource) => resource.roles ?? []
  );
  const roles = normalizeRoles([...realmRoles, ...resourceRoles]);
  const permissions = getPermissionsForRoles(roles);

  return {
    authenticated: true,
    authEnabled: true,
    mode: "oidc-bearer",
    user: {
      name: payload.name ?? payload.preferred_username ?? null,
      email: payload.email ?? null,
      sub: payload.sub ?? null,
      login: payload.preferred_username ?? null,
    },
    roles,
    permissions,
  };
}
