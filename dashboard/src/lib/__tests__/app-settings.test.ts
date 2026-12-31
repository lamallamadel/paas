import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PATCH } from "@/app/api/apps/[name]/settings/route";
import { refusalText, settingsChanges } from "@/lib/app-settings";
import { changeSettingsViaControlPlane } from "@/lib/control-plane-client";
import { requireIdentity } from "@/lib/require-identity";

vi.mock("@/lib/require-identity");
vi.mock("@/lib/control-plane-client", async (original) => ({
  ...(await original<object>()),
  changeSettingsViaControlPlane: vi.fn(),
}));

const params = { params: Promise.resolve({ name: "web" }) };
const patch = (body: string) =>
  PATCH(
    new NextRequest("http://localhost/api/apps/web/settings", {
      method: "PATCH",
      body,
      headers: { "x-real-ip": crypto.randomUUID() },
    }),
    params
  );
const as = (roles: string[]) => vi.mocked(requireIdentity).mockResolvedValue({ authenticated: true, roles } as never);

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.mocked(changeSettingsViaControlPlane).mockResolvedValue({ name: "web", changed: ["replicas"] });
});
afterEach(() => vi.restoreAllMocks());

describe("settings of an app", () => {
  it("are changed by an account with a role, if the control plane agrees", async () => {
    as([]);
    expect((await patch('{"replicas":2}')).status).toBe(403);
    expect(changeSettingsViaControlPlane).not.toHaveBeenCalled();
    as(["operator"]);
    const answer = await patch('{"replicas":2}');
    expect([answer.status, await answer.json()]).toEqual([200, { name: "web", changed: ["replicas"] }]);
    expect(changeSettingsViaControlPlane).toHaveBeenCalledWith("web", { replicas: 2 });
  });

  it("explain a refusal with its code, and never log the values", async () => {
    as(["operator"]);
    vi.mocked(changeSettingsViaControlPlane).mockRejectedValue(
      new Error('control-plane request failed with HTTP 400: {"success": false, "code": "volume", "error": "one instance"}')
    );
    const answer = await patch('{"variables":{"MODE":"private-value"}}');
    expect([answer.status, await answer.json()]).toEqual([400, { error: "one instance", code: "volume" }]);
    expect(JSON.stringify(vi.mocked(console.log).mock.calls)).not.toContain("private-value");
    for (const body of ["not json", "[]", "3", "null"]) expect((await patch(body)).status).toBe(400);
  });
});

describe("settingsChanges", () => {
  const app = { image: "acme/web:1", replicas: 2, ingress: { host: "web.dev.local" } };
  it("sends only what the person changed", () => {
    expect(settingsChanges(app, { image: " acme/web:2 ", replicas: "2", host: "web.dev.local" })).toEqual({ image: "acme/web:2" });
    expect(settingsChanges(app, { image: "acme/web:1", replicas: "3", host: " Shop.Example.com " })).toEqual({
      replicas: 3,
      host: "shop.example.com",
    });
    expect(settingsChanges(app, { image: "acme/web:1", replicas: "2", host: "web.dev.local" })).toEqual({});
  });
  it("ignores the fields that are not shown", () => {
    expect(settingsChanges({ image: "built" }, { image: null, replicas: "1", host: null })).toEqual({});
  });
});

describe("refusalText", () => {
  it("tells what to do", () => {
    expect(refusalText(400, "volume")).toContain("volume");
    expect(refusalText(400, "host-used")).toContain("autre application");
    expect(refusalText(403)).toContain("rôle");
    expect(refusalText(502)).toBeTruthy();
  });
});
