import { describe, it, expect, vi, beforeEach } from "vitest";
import { requireIdentity } from "../require-identity";
import { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";

let mockAuthEnabled = true;

vi.mock("next-auth/jwt");
vi.mock("../auth-enabled", () => ({
  get authEnabled() { return mockAuthEnabled; }
}));
vi.mock("../keycloak-bearer", () => ({
  getKeycloakBearerIdentity: vi.fn(),
}));

describe("requireIdentity", () => {
  const mockRequest = new NextRequest("http://localhost/api/test");

  beforeEach(() => {
    vi.resetAllMocks();
    process.env.PAAS_API_TOKEN = "test-static-token";
    process.env.NEXTAUTH_SECRET = "test-secret";
    mockAuthEnabled = true;
  });

  it("returns platform-admin identity when auth is disabled", async () => {
    mockAuthEnabled = false;
    
    const identity = await requireIdentity(mockRequest);
    expect(identity.authenticated).toBe(true);
    expect(identity.mode).toBe("disabled");
    expect(identity.roles).toContain("platform-admin");
  });

  it("returns unauthenticated when no credentials provided and auth enabled", async () => {
    mockAuthEnabled = true;
    vi.mocked(getToken).mockResolvedValue(null);

    const identity = await requireIdentity(mockRequest);
    expect(identity.authenticated).toBe(false);
    expect(identity.mode).toBe("none");
  });

  it("validates static bearer token when allowed", async () => {
    mockAuthEnabled = true;
    const req = new NextRequest("http://localhost", {
      headers: { authorization: "Bearer test-static-token" },
    });
    
    const identity = await requireIdentity(req, { allowStaticToken: true });
    expect(identity.authenticated).toBe(true);
    expect(identity.mode).toBe("bearer");
    expect(identity.roles).toContain("platform-admin");
  });

  it("identifies user via next-auth cookie", async () => {
    mockAuthEnabled = true;
    vi.mocked(getToken).mockResolvedValue({
      loginAt: Math.floor(Date.now() / 1000),
      name: "Test User",
      email: "test@example.com",
      sub: "123",
      roles: ["operator"],
    } as unknown as import("next-auth/jwt").JWT);

    const identity = await requireIdentity(mockRequest);
    expect(identity.authenticated).toBe(true);
    expect(identity.mode).toBe("cookie");
    expect(identity.roles).toContain("operator");
    expect(identity.user?.name).toBe("Test User");
  });
});
