import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DELETE, GET, POST } from "@/app/api/apps/[name]/hook/route";
import { POST as CALL } from "@/app/api/hooks/apps/[name]/route";
import { createHookViaControlPlane, deleteHookViaControlPlane, getHookViaControlPlane } from "@/lib/control-plane-client";
import { requireIdentity } from "@/lib/require-identity";
import { middleware } from "@/middleware";

vi.mock("@/lib/require-identity");
vi.mock("@/lib/control-plane-client", async (original) => ({
  ...(await original<object>()),
  getHookViaControlPlane: vi.fn(),
  createHookViaControlPlane: vi.fn(),
  deleteHookViaControlPlane: vi.fn(),
}));

const as = (role: string) =>
  vi.mocked(requireIdentity).mockResolvedValue({ authenticated: true, roles: [role] } as never);
const params = (name = "web") => ({ params: Promise.resolve({ name }) });
const request = (method: string) =>
  new NextRequest("http://localhost/api/apps/web/hook", { method, headers: { "x-real-ip": crypto.randomUUID() } });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getHookViaControlPlane).mockResolvedValue({ name: "web", enabled: true, accepts: "push" });
  vi.mocked(createHookViaControlPlane).mockResolvedValue({ name: "web", enabled: true, accepts: "push", secret: "s" });
  vi.mocked(deleteHookViaControlPlane).mockResolvedValue({ name: "web", enabled: false, accepts: "push" });
});

describe("deployment address of an app", () => {
  it("is readable by a reader, and changed only if the control plane agrees", async () => {
    as("viewer");
    const refused = new Error('control-plane request failed with HTTP 403: {"error": "forbidden"}');
    vi.mocked(createHookViaControlPlane).mockRejectedValueOnce(refused);
    vi.mocked(deleteHookViaControlPlane).mockRejectedValueOnce(refused);
    expect((await GET(request("GET"), params())).status).toBe(200);
    expect((await POST(request("POST"), params())).status).toBe(403);
    expect((await DELETE(request("DELETE"), params())).status).toBe(403);

    as("operator");
    const created = await POST(request("POST"), params());
    expect(created.status).toBe(201);
    expect(created.headers.get("cache-control")).toBe("no-store");
    expect((await created.json()).secret).toBe("s");
    expect((await DELETE(request("DELETE"), params())).status).toBe(200);
  });
});

describe("public entry", () => {
  const send = (init: { body?: BodyInit; headers?: Record<string, string>; name?: string } = {}) =>
    CALL(
      new NextRequest("http://localhost/api/hooks/apps/web", {
        method: "POST",
        body: init.body ?? '{"a": 1}',
        headers: { "x-real-ip": crypto.randomUUID(), ...init.headers },
      }),
      params(init.name)
    );

  beforeEach(() => {
    process.env.CONTROL_PLANE_URL = "http://control-plane:8787";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ success: true, accepted: true, operationId: "op_1" }, { status: 202 }))
    );
  });

  it("forwards the exact bytes and the signature, without any identity", async () => {
    const body = '{ "ref":"é" }\n';
    const response = await send({
      body,
      headers: { "x-hub-signature-256": "sha256=1", authorization: "Bearer x", cookie: "session=1" },
    });
    expect(response.status).toBe(202);
    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe("http://control-plane:8787/v1/hooks/apps/web");
    expect(Buffer.from(init!.body as ArrayBuffer).toString()).toBe(body);
    expect(init!.headers).toEqual({ "x-hub-signature-256": "sha256=1" });
  });

  it("refuses a bad name, a call without signature and a body that is too large", async () => {
    const signed = { "x-hub-signature-256": "sha256=1" };
    expect((await send({ name: "../x", headers: signed })).status).toBe(400);
    expect((await send()).status).toBe(401);
    expect((await send({ headers: signed, body: "x".repeat(5 * 1024 * 1024 + 1) })).status).toBe(413);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("limits the calls of one sender", async () => {
    const headers = { "x-hub-signature-256": "sha256=1", "x-real-ip": "203.0.113.9" };
    const statuses = [];
    for (let i = 0; i < 11; i++) statuses.push((await send({ headers })).status);
    expect(statuses.at(-1)).toBe(429);
  });

  it("answers when the control plane does not", async () => {
    vi.mocked(fetch).mockRejectedValue(new Error("connect ECONNREFUSED 10.0.0.1"));
    const response = await send({ headers: { "x-hub-signature-256": "sha256=1" } });
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("10.0.0.1");
  });

  it("is the only new page open without a login", async () => {
    const open = async (path: string) => (await middleware(new NextRequest(`http://localhost${path}`))).headers.has("x-middleware-next");
    vi.stubEnv("NEXTAUTH_SECRET", "test-only");
    expect(await open("/api/hooks/apps/web")).toBe(true);
    expect(await open("/api/apps/web/hook")).toBe(false);
    expect(await open("/api/hooks-other")).toBe(false);
  });
});
