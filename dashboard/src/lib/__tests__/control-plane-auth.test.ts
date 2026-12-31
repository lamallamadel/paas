import { createHmac } from "crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getToken } from "next-auth/jwt";

import { controlPlaneAuthHeaders } from "../control-plane-auth";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ cookie: "session=1" }),
}));
vi.mock("next-auth/jwt");
vi.mock("../auth-enabled", () => ({ authEnabled: true }));

const decode = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString());

describe("controlPlaneAuthHeaders", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    process.env.NEXTAUTH_SECRET = "test-secret";
  });

  it("signs a short-lived token carrying the verified identity", async () => {
    vi.mocked(getToken).mockResolvedValue({
      loginAt: Math.floor(Date.now() / 1000),
      name: "Test User",
      sub: "user-1",
      login: "ada",
      roles: ["operator", "not-a-platform-role"],
    } as never);

    const { Authorization } = await controlPlaneAuthHeaders();
    const [head, claims, signature] = Authorization.replace("Bearer ", "").split(".");

    const key = createHmac("sha256", "test-secret").update("paas-control-plane-auth-v1").digest();
    expect(signature).toBe(createHmac("sha256", key).update(`${head}.${claims}`).digest("base64url"));
    expect(decode(head).alg).toBe("HS256");
    const payload = decode(claims);
    expect(payload).toMatchObject({
      iss: "paas-dashboard",
      aud: "paas-control-plane",
      sub: "user-1",
      name: "Test User",
      login: "ada",
      roles: ["operator"],
    });
    expect(payload.exp - payload.iat).toBe(60);
  });

  it("sends no credentials for an unauthenticated request", async () => {
    vi.mocked(getToken).mockResolvedValue(null);
    expect(await controlPlaneAuthHeaders()).toEqual({});
  });
});
