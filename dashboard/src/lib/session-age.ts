/** Same limit as a session of Keycloak: after it, the roles are read again. */
export const SESSION_MAX_AGE = 10 * 3600;

/** The cookie is renewed when it is used, so its own date says nothing of the login. */
export function sessionExpired(token: Record<string, unknown>, now = Math.floor(Date.now() / 1000)): boolean {
  return typeof token.loginAt !== "number" || now - token.loginAt >= SESSION_MAX_AGE;
}
