import { describe, expect, it } from "vitest";
import { navContext } from "../navigation";
import { computePriority } from "../priority-engine";

describe("navContext", () => {
  it("knows in which project and app the page is", () => {
    expect(navContext("/")).toEqual({ project: null, app: null });
    expect(navContext("/projects")).toEqual({ project: null, app: null });
    expect(navContext("/projects/aether/services")).toEqual({ project: "aether", app: null });
    expect(navContext("/projects/aether/apps")).toEqual({ project: "aether", app: null });
    expect(navContext("/projects/aether/apps/aether-ui/logs")).toEqual({ project: "aether", app: "aether-ui" });
  });

  it("does not take the creation pages for a project or an app", () => {
    expect(navContext("/projects/new")).toEqual({ project: null, app: null });
    expect(navContext("/projects/aether/apps/new")).toEqual({ project: "aether", app: null });
  });
});

describe("computePriority", () => {
  it("puts failures first, then what is unknown, and what works last", () => {
    const names = computePriority([
      { name: "a", status: "ok" },
      { name: "b", status: "unknown" },
      { name: "c", status: "warn" },
      { name: "d", status: "error" },
    ]).map(({ name }) => name);
    expect(names).toEqual(["d", "c", "b", "a"]);
  });
});
