import { describe, expect, it } from "vitest";

import { authOptions } from "../auth";
import { SESSION_MAX_AGE, sessionExpired } from "../session-age";

const now = 1_800_000_000;

describe("age of a session", () => {
  it("ends a session ten hours after the login, even when it is used", () => {
    expect(SESSION_MAX_AGE).toBe(10 * 3600);
    expect(sessionExpired({ loginAt: now - SESSION_MAX_AGE + 60 }, now)).toBe(false);
    expect(sessionExpired({ loginAt: now - SESSION_MAX_AGE }, now)).toBe(true);
  });

  it("ends the sessions opened before the date of the login was kept", () => {
    expect(sessionExpired({}, now)).toBe(true);
    expect(sessionExpired({ loginAt: "yesterday" }, now)).toBe(true);
  });

  it("keeps the date of the login when the cookie is renewed", async () => {
    const jwt = authOptions.callbacks!.jwt! as unknown as (args: object) => Promise<{ loginAt?: number }>;
    const opened = await jwt({ token: { sub: "a" }, account: { provider: "keycloak" }, profile: {} });
    expect(Math.abs(opened.loginAt! - Date.now() / 1000)).toBeLessThan(5);
    expect((await jwt({ token: { sub: "a", loginAt: 42 } })).loginAt).toBe(42);
    expect(authOptions.session?.maxAge).toBe(SESSION_MAX_AGE);
  });
});
