import { describe, it, expect } from "vitest";
import {
  ROLE_PERMISSIONS,
  getPermissionsForRoles,
  getRequiredPermission,
  canPerformAction,
  normalizeRoles,
} from "../permissions";

describe("ROLE_PERMISSIONS matrix", () => {
  it("platform-admin has all permissions", () => {
    const adminPerms = ROLE_PERMISSIONS["platform-admin"];
    expect(adminPerms).toContain("apps:read");
    expect(adminPerms).toContain("apps:delete");
    expect(adminPerms).toContain("projects:delete");
    expect(adminPerms).toContain("platform:restart");
    expect(adminPerms).toContain("services:manage");
    expect(adminPerms).toContain("operations:read");
  });

  it("operator lacks critical delete/restart permissions", () => {
    const operatorPerms = ROLE_PERMISSIONS["operator"];
    expect(operatorPerms).toContain("apps:deploy");
    expect(operatorPerms).toContain("projects:create");
    expect(operatorPerms).not.toContain("apps:delete");
    expect(operatorPerms).not.toContain("projects:delete");
    expect(operatorPerms).not.toContain("platform:restart");
  });

  it("auditor has diagnose but no write permissions", () => {
    const auditorPerms = ROLE_PERMISSIONS["auditor"];
    expect(auditorPerms).toContain("apps:diagnose");
    expect(auditorPerms).toContain("operations:read");
    expect(auditorPerms).not.toContain("apps:create");
    expect(auditorPerms).not.toContain("projects:create");
    expect(auditorPerms).not.toContain("apps:deploy");
  });

  it("viewer only has read permissions", () => {
    const viewerPerms = ROLE_PERMISSIONS["viewer"];
    expect(viewerPerms).toContain("apps:read");
    expect(viewerPerms).toContain("projects:read");
    expect(viewerPerms).toContain("platform:read");
    expect(viewerPerms).toContain("operations:read");
    expect(viewerPerms).not.toContain("apps:diagnose");
    expect(viewerPerms).not.toContain("apps:create");
  });
});

describe("getPermissionsForRoles", () => {
  it("combines permissions from multiple roles", () => {
    const perms = getPermissionsForRoles(["viewer", "auditor"]);
    expect(perms).toContain("apps:read");
    expect(perms).toContain("apps:diagnose");
  });

  it("deduplicates permissions", () => {
    const perms = getPermissionsForRoles(["viewer", "viewer"]);
    const count = perms.filter(p => p === "apps:read").length;
    expect(count).toBe(1);
  });
});

describe("getRequiredPermission mapping", () => {
  it("maps app actions correctly", () => {
    expect(getRequiredPermission("deploy")).toBe("apps:deploy");
    expect(getRequiredPermission("restart")).toBe("apps:restart");
    expect(getRequiredPermission("delete")).toBe("apps:delete");
  });

  it("maps project actions correctly", () => {
    expect(getRequiredPermission("project:create")).toBe("projects:create");
    expect(getRequiredPermission("project:delete")).toBe("projects:delete");
  });

  it("maps service actions correctly", () => {
    expect(getRequiredPermission("service:add")).toBe("services:manage");
  });

  it("maps platform/operations correctly", () => {
    expect(getRequiredPermission("platform:restart")).toBe("platform:restart");
    expect(getRequiredPermission("operations:read")).toBe("operations:read");
  });
});

describe("canPerformAction logic", () => {
  it("allows admin to do everything", () => {
    expect(canPerformAction("platform:restart", ["platform-admin"])).toBe(true);
    expect(canPerformAction("project:delete", ["platform-admin"])).toBe(true);
  });

  it("denies viewer from write actions", () => {
    expect(canPerformAction("project:create", ["viewer"])).toBe(false);
    expect(canPerformAction("deploy", ["viewer"])).toBe(false);
  });

  it("denies unknown actions", () => {
    expect(canPerformAction("hack:the:gibson", ["platform-admin"])).toBe(false);
  });
});

describe("normalizeRoles", () => {
  it("filters out invalid strings", () => {
    expect(normalizeRoles(["platform-admin", "hacker"])).toEqual(["platform-admin"]);
  });

  it("handles non-array input gracefully", () => {
    expect(normalizeRoles(null)).toEqual([]);
    expect(normalizeRoles({ role: "admin" })).toEqual([]);
  });
});
