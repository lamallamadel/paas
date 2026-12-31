import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DELETE, PUT } from "@/app/api/apps/[name]/secrets/route";
import { savedSecretDate } from "@/lib/app-variables";
import { removeSecretViaControlPlane, setSecretViaControlPlane } from "@/lib/control-plane-client";
import { requireIdentity } from "@/lib/require-identity";

vi.mock("@/lib/require-identity");
vi.mock("@/lib/control-plane-client", async (original) => ({
  ...(await original<object>()),
  setSecretViaControlPlane: vi.fn(),
  removeSecretViaControlPlane: vi.fn(),
}));

const as = (role: string) =>
  vi.mocked(requireIdentity).mockResolvedValue({ authenticated: true, roles: [role] } as never);
const params = { params: Promise.resolve({ name: "web" }) };
const request = (method: string, body: string) =>
  new NextRequest("http://localhost/api/apps/web/secrets", { method, body, headers: { "x-real-ip": crypto.randomUUID() } });
const body = JSON.stringify({ variable: "API_KEY", value: "very-secret" });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(setSecretViaControlPlane).mockResolvedValue({ name: "web", secrets: ["API_KEY"] });
  vi.mocked(removeSecretViaControlPlane).mockResolvedValue({ name: "web", secrets: [] });
});
afterEach(() => vi.restoreAllMocks());

describe("secrets of an app", () => {
  it("are changed by an account with a role, if the control plane agrees", async () => {
    vi.mocked(requireIdentity).mockResolvedValue({ authenticated: true, roles: [] } as never);
    expect((await PUT(request("PUT", body), params)).status).toBe(403);
    expect((await DELETE(request("DELETE", body), params)).status).toBe(403);
    expect(setSecretViaControlPlane).not.toHaveBeenCalled();

    as("operator");
    expect((await PUT(request("PUT", body), params)).status).toBe(200);
    expect(setSecretViaControlPlane).toHaveBeenCalledWith("web", "API_KEY", "very-secret");
    expect((await DELETE(request("DELETE", body), params)).status).toBe(200);
    expect(removeSecretViaControlPlane).toHaveBeenCalledWith("web", "API_KEY");
  });

  it("never reach the logs or the answer", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    as("operator");
    const answer = await PUT(request("PUT", body), params);
    expect((await answer.text()) + JSON.stringify(log.mock.calls)).not.toContain("very-secret");
  });

  it("explain a refusal with its status", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    as("operator");
    vi.mocked(setSecretViaControlPlane).mockRejectedValue(
      new Error('control-plane request failed with HTTP 409: {"success": false, "error": "deploy the project once"}')
    );
    const answer = await PUT(request("PUT", body), params);
    expect([answer.status, await answer.json()]).toEqual([409, { error: "deploy the project once" }]);
    expect((await PUT(request("PUT", "not json"), params)).status).toBe(400);
  });
});

describe("savedSecretDate", () => {
  const variable = (name: string, key: string) => ({ name: "API_KEY", valueFrom: { secretKeyRef: { name, key } } });
  it("reads the date of a value typed in the dashboard", () => {
    expect(savedSecretDate(variable("paas-app-secrets", "web.API_KEY.20261231180502123456"))).toBe("2026-12-31T18:05:02Z");
    expect(savedSecretDate(variable("db-credentials", "password"))).toBeNull();
    expect(savedSecretDate({ name: "MODE", value: "live" })).toBeNull();
  });
});
