import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET as ACCESS } from "@/app/api/access/route";
import { GET as LOGS } from "@/app/api/apps/[name]/logs-search/route";
import { POST as DEPLOY } from "@/app/api/apps/[name]/deploy/route";
import { GET as BRANCH } from "@/app/api/github/branch/route";
import { GET as REPOS } from "@/app/api/github/repos/route";
import { GET as DATABASE } from "@/app/api/platform/database/route";
import { DELETE, GET, POST } from "@/app/api/projects/[name]/members/route";
import { canPerformAction } from "@/lib/action-guard";
import * as controlPlane from "@/lib/control-plane-client";
import { getDefaultBranch, listUserRepos } from "@/lib/github";
import { requireIdentity } from "@/lib/require-identity";

vi.mock("@/lib/require-identity");
vi.mock("@/lib/github", () => ({
  isGitHubConfigured: () => true,
  getGitHubToken: () => "token",
  listUserRepos: vi.fn(async () => []),
  getDefaultBranch: vi.fn(async () => "main"),
}));
vi.mock("@/lib/control-plane-client", async (original) => ({
  ...(await original<object>()),
  getAccessViaControlPlane: vi.fn(),
  getAppInfoViaControlPlane: vi.fn(),
  getPlatformModuleViaControlPlane: vi.fn(),
  deployAppViaControlPlane: vi.fn(),
  listMembersViaControlPlane: vi.fn(),
  setMemberViaControlPlane: vi.fn(),
  removeMemberViaControlPlane: vi.fn(),
}));

const as = (...roles: string[]) =>
  vi.mocked(requireIdentity).mockResolvedValue({ authenticated: true, roles } as never);
const params = { params: Promise.resolve({ name: "acme" }) };
const request = (path: string, method = "GET", body?: unknown) =>
  new NextRequest(`http://localhost${path}`, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: { "x-real-ip": crypto.randomUUID() },
  });
const refused = (status: number, error: string) =>
  new Error(`control-plane request failed with HTTP ${status}: ${JSON.stringify({ success: false, error })}`);

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ status: "success", data: { result: [] } })));
});

describe("who decides", () => {
  it("leaves what concerns a project to the control plane", () => {
    for (const role of ["viewer", "operator"]) {
      expect(canPerformAction("deploy", [role])).toBe(true);
      expect(canPerformAction("members:manage", [role])).toBe(true);
      expect(canPerformAction("platform:read", [role])).toBe(false);
      expect(canPerformAction("platform:restart", [role])).toBe(false);
    }
    expect(canPerformAction("project:create", ["operator"])).toBe(true);
    expect(canPerformAction("project:create", ["viewer"])).toBe(false);
    expect(canPerformAction("deploy", [])).toBe(false);
    expect(canPerformAction("deploy", ["unknown"])).toBe(false);
    expect(canPerformAction("not-an-action", ["platform-admin"])).toBe(false);
  });

  it("gives its refusal as it is", async () => {
    as("viewer");
    vi.mocked(controlPlane.deployAppViaControlPlane).mockRejectedValue(refused(404, "not found"));
    expect((await DEPLOY(request("/api/apps/acme/deploy", "POST"), params)).status).toBe(404);
    vi.mocked(controlPlane.deployAppViaControlPlane).mockRejectedValue(refused(403, "forbidden"));
    const answer = await DEPLOY(request("/api/apps/acme/deploy", "POST"), params);
    expect(answer.status).toBe(403);
    expect((await answer.json()).error).toBe("forbidden");
  });

  it("asks it for the rights in one app or project", async () => {
    as("viewer");
    const access = { project: "acme", role: "developer", permissions: ["apps:read"] };
    vi.mocked(controlPlane.getAccessViaControlPlane).mockResolvedValue(access as never);
    expect(await (await ACCESS(request("/api/access?app=api"))).json()).toMatchObject(access);
    expect(controlPlane.getAccessViaControlPlane).toHaveBeenCalledWith({ app: "api", project: undefined });
  });
});

describe("what does not go through the control plane", () => {
  it("shows the stored logs only to those who may diagnose the app", async () => {
    as("viewer");
    vi.mocked(controlPlane.getAppInfoViaControlPlane).mockResolvedValue({ namespace: "project-acme" } as never);
    vi.mocked(controlPlane.getAccessViaControlPlane).mockResolvedValue({ permissions: ["apps:read"] } as never);
    expect((await LOGS(request("/api/apps/acme/logs-search"), params)).status).toBe(403);
    vi.mocked(controlPlane.getAccessViaControlPlane).mockRejectedValue(new Error("down"));
    expect((await LOGS(request("/api/apps/acme/logs-search"), params)).status).toBe(503);
    expect(fetch).not.toHaveBeenCalled();
    vi.mocked(controlPlane.getAccessViaControlPlane).mockResolvedValue({ permissions: ["apps:diagnose"] } as never);
    expect((await LOGS(request("/api/apps/acme/logs-search"), params)).status).toBe(200);
  });

  it("shows the repositories of the platform to its administrators only", async () => {
    for (const role of ["viewer", "auditor", "operator"]) {
      as(role);
      expect((await REPOS(request("/api/github/repos"))).status).toBe(403);
      expect((await BRANCH(request("/api/github/branch?repo=a/b"))).status).toBe(403);
    }
    expect(listUserRepos).not.toHaveBeenCalled();
    expect(getDefaultBranch).not.toHaveBeenCalled();
    as("platform-admin");
    expect((await REPOS(request("/api/github/repos"))).status).toBe(200);
  });

  it("keeps the infrastructure for administrators and auditors", async () => {
    as("operator");
    expect((await DATABASE(request("/api/platform/database"))).status).toBe(403);
  });
});

describe("members", () => {
  const members = [{ id: "u1", login: "ada", name: "Ada", role: "owner" }];

  it("lists, sets and removes them", async () => {
    as("operator");
    vi.mocked(controlPlane.listMembersViaControlPlane).mockResolvedValue({ members } as never);
    vi.mocked(controlPlane.setMemberViaControlPlane).mockResolvedValue({ members } as never);
    vi.mocked(controlPlane.removeMemberViaControlPlane).mockResolvedValue({ members: [] } as never);
    expect(await (await GET(request("/api/projects/acme/members"), params)).json()).toEqual({ members });
    const body = { login: "ada", role: "owner", other: 1 };
    expect((await POST(request("/api/projects/acme/members", "POST", body), params)).status).toBe(200);
    expect(controlPlane.setMemberViaControlPlane).toHaveBeenCalledWith("acme", "ada", "owner");
    expect((await DELETE(request("/api/projects/acme/members", "DELETE", { id: "u1" }), params)).status).toBe(200);
    expect(controlPlane.removeMemberViaControlPlane).toHaveBeenCalledWith("acme", "u1");
  });

  it("explains a refusal", async () => {
    as("operator");
    vi.mocked(controlPlane.removeMemberViaControlPlane).mockRejectedValue(refused(409, "a project needs an owner"));
    const answer = await DELETE(request("/api/projects/acme/members", "DELETE", { id: "u1" }), params);
    expect([answer.status, (await answer.json()).error]).toEqual([409, "a project needs an owner"]);
    vi.mocked(controlPlane.listMembersViaControlPlane).mockRejectedValue(new Error("down"));
    expect((await GET(request("/api/projects/acme/members"), params)).status).toBe(502);
  });
});
