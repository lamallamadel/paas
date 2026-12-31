import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET } from "@/app/api/apps/[name]/revisions/route";
import { POST } from "@/app/api/apps/[name]/rollback/route";
import { listRevisionsViaControlPlane, rollbackAppViaControlPlane } from "@/lib/control-plane-client";
import { requireIdentity } from "@/lib/require-identity";
import { DASHBOARD_APP_NAME } from "@/lib/self-deploy-guard";

vi.mock("@/lib/require-identity");
vi.mock("@/lib/control-plane-client");

const as = (role: string) =>
  vi.mocked(requireIdentity).mockResolvedValue({ authenticated: true, roles: [role] } as never);

function rollback(body: string, name = "web") {
  const request = new NextRequest(`http://localhost/api/apps/${name}/rollback`, {
    method: "POST",
    body,
    headers: { "x-real-ip": crypto.randomUUID() },
  });
  return POST(request, { params: Promise.resolve({ name }) });
}

describe("rollback route", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(rollbackAppViaControlPlane).mockResolvedValue({ success: true, output: "" } as never);
  });

  it("asks the control plane to restore the chosen revision", async () => {
    as("operator");
    expect((await rollback('{"revision": 3}')).ok).toBe(true);
    expect(rollbackAppViaControlPlane).toHaveBeenCalledWith("web", 3);
  });

  it.each(["", "{}", '{"revision": "3"}', '{"revision": 0}', '{"revision": 1.5}'])("refuses the body %j", async (body) => {
    as("operator");
    expect((await rollback(body)).status).toBe(400);
    expect(rollbackAppViaControlPlane).not.toHaveBeenCalled();
  });

  it("gives the refusal of the control plane to a reader, who can still read the list", async () => {
    as("viewer");
    vi.mocked(rollbackAppViaControlPlane).mockRejectedValue(
      new Error('control-plane request failed with HTTP 403: {"error": "forbidden"}')
    );
    vi.mocked(listRevisionsViaControlPlane).mockResolvedValue({ name: "web", revisions: [] });
    expect((await rollback('{"revision": 3}')).status).toBe(403);
    const listed = await GET(new NextRequest("http://localhost"), { params: Promise.resolve({ name: "web" }) });
    expect(listed.status).toBe(200);
  });

  it("does not let the dashboard replace itself", async () => {
    as("platform-admin");
    expect((await rollback('{"revision": 3}', DASHBOARD_APP_NAME)).status).toBe(409);
  });
});
