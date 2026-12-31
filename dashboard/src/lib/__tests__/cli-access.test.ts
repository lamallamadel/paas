import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

declare global {
  interface ImportMeta {
    glob<T>(pattern: string): Record<string, () => Promise<T>>;
  }
}

vi.mock("@/lib/auth-enabled", () => ({ authEnabled: true, authMisconfigured: false, getAuthMisconfigurationMessage: () => "" }));

import { GET } from "@/app/api/auth/cli/route";
import { middleware } from "@/middleware";

const visit = (path: string, authorization?: string) =>
  middleware(new NextRequest(`http://localhost${path}`, authorization ? { headers: { authorization } } : undefined));

describe("access of the CLI", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("lets the API check a signed call itself", async () => {
    expect((await visit("/api/apps", "Bearer a.b.c")).headers.get("x-middleware-next")).toBe("1");
  });

  it("still sends the others to the login page", async () => {
    for (const response of [await visit("/api/apps"), await visit("/api/apps", "Basic eA=="), await visit("/projects", "Bearer a.b.c")]) {
      expect(response.headers.get("location")).toContain("/login");
    }
  });

  // The middleware no longer protects a signed call: a route that forgets the check would be open to all.
  it("refuses an unknown caller on every method of every route", async () => {
    vi.stubEnv("NEXTAUTH_SECRET", "test");
    const open = ["health", "auth/[...nextauth]", "auth/federated-logout", "auth/cli", "hooks/apps/[name]"];
    const files = import.meta.glob<Record<string, unknown>>("../../app/api/**/route.ts");
    const params = Promise.resolve({ name: "web", id: "op_1", service: "redis" });
    let calls = 0;
    for (const [file, load] of Object.entries(files)) {
      const route = file.replace("../../app/api/", "").replace("/route.ts", "");
      if (open.includes(route)) continue;
      const handlers = await load();
      for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"]) {
        const handler = handlers[method] as ((request: NextRequest, context: object) => Promise<Response>) | undefined;
        if (!handler) continue;
        calls += 1;
        const body = method === "GET" ? undefined : "{}";
        const request = new NextRequest("http://localhost/", { method, body, headers: { authorization: "Bearer a.b.c" } });
        expect((await handler(request, { params })).status, `${method} ${route}`).toBe(401);
      }
    }
    expect(calls).toBeGreaterThan(50);
  }, 60_000);

  it("tells where to sign in", async () => {
    vi.stubEnv("KEYCLOAK_ISSUER", "https://auth.example.com/realms/paas");
    expect(await (await GET()).json()).toEqual({ issuer: "https://auth.example.com/realms/paas", clientId: "paas-cli" });
    vi.stubEnv("KEYCLOAK_ISSUER", "");
    expect((await GET()).status).toBe(404);
  });
});
