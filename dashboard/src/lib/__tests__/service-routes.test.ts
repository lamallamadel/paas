import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DELETE } from "@/app/api/projects/[name]/services/[service]/route";
import { POST as attach } from "@/app/api/projects/[name]/services/[service]/attach/route";
import { POST as detach } from "@/app/api/projects/[name]/services/[service]/detach/route";
import {
  attachServiceViaControlPlane,
  detachServiceViaControlPlane,
  removeServiceViaControlPlane,
} from "@/lib/control-plane-client";
import { requireIdentity } from "@/lib/require-identity";

vi.mock("@/lib/require-identity");
vi.mock("@/lib/control-plane-client");

const cases = [
  { name: "attach", handler: attach, method: "POST", call: vi.mocked(attachServiceViaControlPlane) },
  { name: "detach", handler: detach, method: "POST", call: vi.mocked(detachServiceViaControlPlane) },
  { name: "remove", handler: DELETE, method: "DELETE", call: vi.mocked(removeServiceViaControlPlane) },
];

function send({ handler, method }: (typeof cases)[number]) {
  const request = new NextRequest("http://localhost/api/projects/demo/services/redis", {
    method,
    body: method === "POST" ? JSON.stringify({ appName: "web" }) : undefined,
  });
  return handler(request, { params: Promise.resolve({ name: "demo", service: "redis" }) });
}

describe.each(cases)("$name service route", (route) => {
  beforeEach(() => {
    vi.resetAllMocks();
    route.call.mockResolvedValue({ success: true } as never);
  });

  it.each(["platform-admin", "operator"])("lets %s through to the control plane", async (role) => {
    vi.mocked(requireIdentity).mockResolvedValue({ authenticated: true, roles: [role] } as never);
    expect((await send(route)).status).not.toBe(403);
    expect(route.call).toHaveBeenCalledOnce();
  });

  it.each(["auditor", "viewer"])("refuses %s", async (role) => {
    vi.mocked(requireIdentity).mockResolvedValue({ authenticated: true, roles: [role] } as never);
    expect((await send(route)).status).toBe(403);
    expect(route.call).not.toHaveBeenCalled();
  });
});
