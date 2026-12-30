import { describe, expect, it } from "vitest";
import { imageRows } from "../app-images";
import { countPlatform, moduleStatusLabel, PLATFORM_MODULES } from "../platform";
import { countProjects } from "../project-health";
import type { ProjectInfo } from "../types";

const deployment = (name: string, readyReplicas: number, replicas = 1) => ({ name, readyReplicas, replicas });
const project = (changes: Partial<ProjectInfo>) =>
  ({ name: "acme", status: "running", apps: [], services: {}, warnings: [], live: { deployments: [], pods: [] }, ...changes }) as unknown as ProjectInfo;

describe("figures of the home page", () => {
  it("count the apps by state, and only the services in use", () => {
    const projects = [
      project({
        apps: ["api", "web", "job"],
        services: { postgres: "dedicated", redis: "none" } as ProjectInfo["services"],
        live: { deployments: [deployment("api", 1), deployment("web", 0)], pods: [] } as unknown as ProjectInfo["live"],
      }),
      project({ name: "empty" }),
    ];
    expect(countProjects(projects)).toEqual({ apps: 3, running: 1, failing: 1, unknown: 0, services: 1 });
  });

  it("tell the unknown apps apart, instead of counting them as stopped", () => {
    const silent = project({ status: "unknown", apps: ["api"], warnings: ["Live project status is not available"] });
    expect(countProjects([silent])).toMatchObject({ apps: 1, running: 0, failing: 0, unknown: 1 });
  });

  it("are zero without a project", () => {
    expect(countProjects([])).toEqual({ apps: 0, running: 0, failing: 0, unknown: 0, services: 0 });
  });
});

describe("figures of the platform", () => {
  it("count each component once", () => {
    expect(countPlatform(["ok", "ok", "warn", "error", "unknown"])).toEqual({ ok: 2, warn: 1, error: 1, unknown: 1 });
  });
});

describe("image of an app", () => {
  it("is shown once when the cluster runs the one of the contract, or did not tell", () => {
    for (const live of ["api:1", undefined, null]) expect(imageRows("api:1", live)).toEqual([["Référence", "api:1"]]);
  });

  it("shows both when they differ", () => {
    expect(imageRows("api:2", "api:1")).toEqual([
      ["Dans le contrat", "api:2"],
      ["Dans le cluster", "api:1"],
    ]);
  });
});

describe("backups", () => {
  it("are a component of their own, up to date or late, and never online", () => {
    expect(PLATFORM_MODULES.find(({ name }) => (name as string) === "backups")?.label).toBe("Sauvegardes");
    expect(moduleStatusLabel("backups", "ok")).toBe("À jour");
    expect(moduleStatusLabel("backups", "warn")).toBe("À vérifier");
    expect(moduleStatusLabel("backups", "unknown")).toBe("Inconnu");
    expect(moduleStatusLabel("cache", "ok")).toBe("En ligne");
  });
});
