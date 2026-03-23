export type AuthMode = "required" | "optional" | "disabled";

const REQUIRED_AUTH_ENV_VARS = [
  "KEYCLOAK_ISSUER",
  "KEYCLOAK_CLIENT_ID",
  "KEYCLOAK_CLIENT_SECRET",
  "NEXTAUTH_SECRET",
] as const;

function normalizeAuthMode(input: string | undefined): AuthMode {
  switch ((input ?? "").toLowerCase()) {
    case "disabled":
      return "disabled";
    case "optional":
      return "optional";
    case "required":
    default:
      return "required";
  }
}

export const authMode: AuthMode = normalizeAuthMode(process.env.AUTH_MODE);

export const missingAuthEnvVars = REQUIRED_AUTH_ENV_VARS.filter(
  (key) => !process.env[key]
);

export const authConfigComplete = missingAuthEnvVars.length === 0;

export const authMisconfigured =
  authMode === "required" && !authConfigComplete;

export const authEnabled =
  authMode === "disabled"
    ? false
    : authMode === "optional"
      ? authConfigComplete
      : authConfigComplete;

export function getAuthMisconfigurationMessage(): string {
  return `AUTH_MODE=${authMode} but missing auth environment variables: ${missingAuthEnvVars.join(", ")}`;
}
