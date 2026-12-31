import { NextRequest } from "next/server";
import { afterEach, expect, it, vi } from "vitest";
import { GET } from "@/app/api/apps/[name]/logs/route";

vi.mock("@/lib/require-identity", () => ({
  requireIdentity: async () => ({ authenticated: true, roles: ["platform-admin"] }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it.each(["", "?follow=true"])("says that the app of another project is not found, not that the platform is down (%s)", async (query) => {
  vi.stubEnv("PAAS_CONTROL_PLANE_URL", "http://control-plane");
  vi.stubEnv("PAAS_CONTROL_PLANE_JWT_SECRET", "x".repeat(40));
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ error: "not found" }), { status: 404 }));
  const response = await GET(new NextRequest(`http://localhost/${query}`), { params: Promise.resolve({ name: "web" }) });
  expect([response.status, await response.json()]).toEqual([404, { error: "not found" }]);
});
