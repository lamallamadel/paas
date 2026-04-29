import { describe, it, expect, beforeEach } from "vitest";
import {
  canPerformAction,
  forbiddenActionResponse,
  normalizeRoles,
  getPermissionsForRoles,
  getRequiredPermission,
} from "../permissions";
import { checkRateLimit, getRequesterId } from "../action-guard";

describe("normalizeRoles", () => {
  it("filters valid platform roles", () => {
    expect(normalizeRoles(["platform-admin", "viewer"])).toEqual([
      "platform-admin",
      "viewer",
    ]);
  });

  it("removes unknown roles", () => {
    expect(normalizeRoles(["platform-admin", "superuser"])).toEqual([
      "platform-admin",
    ]);
  });

  it("returns empty array for non-array input", () => {
    expect(normalizeRoles("platform-admin")).toEqual([]);
    expect(normalizeRoles(null)).toEqual([]);
    expect(normalizeRoles(undefined)).toEqual([]);
  });

  it("deduplicates roles", () => {
    expect(normalizeRoles(["viewer", "viewer"])).toEqual(["viewer"]);
  });
});

describe("getPermissionsForRoles", () => {
  it("platform-admin gets all permissions", () => {
    const perms = getPermissionsForRoles(["platform-admin"]);
    expect(perms).toContain("apps:read");
    expect(perms).toContain("apps:deploy");
    expect(perms).toContain("apps:delete");
    expect(perms).toContain("apps:create");
    expect(perms).toContain("apps:restart");
    expect(perms).toContain("apps:diagnose");
    expect(perms).toContain("projects:read");
    expect(perms).toContain("projects:create");
    expect(perms).toContain("projects:deploy");
    expect(perms).toContain("projects:delete");
    expect(perms).toContain("services:manage");
    expect(perms).toContain("platform:read");
    expect(perms).toContain("platform:restart");
    expect(perms).toContain("operations:read");
  });

  it("viewer gets basic read permissions", () => {
    const perms = getPermissionsForRoles(["viewer"]);
    expect(perms).toContain("apps:read");
    expect(perms).toContain("projects:read");
    expect(perms).toContain("platform:read");
    expect(perms).toContain("operations:read");
    expect(perms).toHaveLength(4);
  });

  it("operator permissions and restrictions", () => {
    const perms = getPermissionsForRoles(["operator"]);
    expect(perms).not.toContain("apps:delete");
    expect(perms).not.toContain("projects:delete");
    expect(perms).not.toContain("platform:restart");
    expect(perms).toContain("apps:deploy");
    expect(perms).toContain("projects:create");
  });
});

describe("getRequiredPermission", () => {
  it("maps deploy to apps:deploy", () => {
    expect(getRequiredPermission("deploy")).toBe("apps:deploy");
  });

  it("maps delete to apps:delete", () => {
    expect(getRequiredPermission("delete")).toBe("apps:delete");
  });

  it("returns null for unknown action", () => {
    expect(getRequiredPermission("unknown-action")).toBeNull();
  });
});

describe("canPerformAction", () => {
  it("platform-admin can deploy", () => {
    expect(canPerformAction("deploy", ["platform-admin"])).toBe(true);
  });

  it("viewer cannot deploy", () => {
    expect(canPerformAction("deploy", ["viewer"])).toBe(false);
  });

  it("operator cannot delete", () => {
    expect(canPerformAction("delete", ["operator"])).toBe(false);
  });

  it("returns false for unknown action", () => {
    expect(canPerformAction("unknown", ["platform-admin"])).toBe(false);
  });

  it("returns false for invalid roles input", () => {
    expect(canPerformAction("deploy", null)).toBe(false);
  });
});

describe("forbiddenActionResponse", () => {
  it("includes action and required permission", () => {
    const resp = forbiddenActionResponse("deploy", ["viewer"]);
    expect(resp.error).toBe("Forbidden");
    expect(resp.action).toBe("deploy");
    expect(resp.requiredPermission).toBe("apps:deploy");
    expect(resp.roles).toEqual(["viewer"]);
  });
});

describe("getRequesterId", () => {
  it("returns x-forwarded-for when present", () => {
    const headers = new Headers({ "x-forwarded-for": "1.2.3.4" });
    expect(getRequesterId(headers)).toBe("1.2.3.4");
  });

  it("falls back to x-real-ip", () => {
    const headers = new Headers({ "x-real-ip": "5.6.7.8" });
    expect(getRequesterId(headers)).toBe("5.6.7.8");
  });

  it("returns local-user when no headers", () => {
    const headers = new Headers();
    expect(getRequesterId(headers)).toBe("local-user");
  });
});

describe("checkRateLimit", () => {
  beforeEach(() => {
    // Rate limiter is stateful — use unique keys to avoid test pollution
  });

  it("allows requests within limit", () => {
    const id = `test-${Date.now()}`;
    for (let i = 0; i < 10; i++) {
      expect(checkRateLimit("test-action", id)).toBe(true);
    }
  });

  it("blocks requests exceeding limit", () => {
    const id = `test-excess-${Date.now()}`;
    for (let i = 0; i < 10; i++) {
      checkRateLimit("test-excess", id);
    }
    expect(checkRateLimit("test-excess", id)).toBe(false);
  });
});
