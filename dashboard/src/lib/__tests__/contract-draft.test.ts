import { describe, it, expect } from "vitest";
import { buildContractDraft, buildContractYaml } from "../contract-draft";

type Draft = {
  name: string;
  namespace: string;
  image: string;
  port: number;
  replicas: number;
  source: { type: string; repo: string };
  resources: { limits: { cpu: string; memory: string } };
  extraVolumes: unknown[];
  extraVolumeMounts: { mountPath: string }[];
};

describe("buildContractDraft", () => {
  it("builds a basic contract with default values", () => {
    const draft = buildContractDraft({
      name: "test-app",
      profile: "default",
      image: "nginx:latest",
    }) as unknown as Draft;

    expect(draft.name).toBe("test-app");
    expect(draft.namespace).toBe("project-test-app");
    expect(draft.image).toBe("nginx:latest");
    expect(draft.port).toBe(8080);
    expect(draft.replicas).toBe(1);
  });

  it("handles git source types", () => {
    const draft = buildContractDraft({
      name: "git-app",
      profile: "default",
      image: "",
      sourceType: "git",
      repo: "https://github.com/org/repo",
      registry: "ghcr.io/org/repo",
    }) as unknown as Draft;

    expect(draft.image).toBe("<will-be-set-by-build>");
    expect(draft.source.type).toBe("git");
    expect(draft.source.repo).toBe("https://github.com/org/repo");
  });

  it("sets specific resource limits", () => {
    const draft = buildContractDraft({
      name: "beefy-app",
      profile: "default",
      image: "nginx",
      cpuLimit: "1000m",
      memoryLimit: "1Gi",
    }) as unknown as Draft;

    expect(draft.resources.limits.cpu).toBe("1000m");
    expect(draft.resources.limits.memory).toBe("1Gi");
  });

  it("applies nginx profile volumes", () => {
    const draft = buildContractDraft({
      name: "web",
      profile: "nginx",
      image: "nginx",
    }) as unknown as Draft;

    expect(draft.extraVolumes).toHaveLength(2);
    expect(draft.extraVolumeMounts[0].mountPath).toBe("/var/cache/nginx");
  });
});

describe("buildContractYaml", () => {
  it("returns a valid YAML string", () => {
    const yaml = buildContractYaml({
      name: "yaml-app",
      profile: "default",
      image: "nginx",
    });
    expect(typeof yaml).toBe("string");
    expect(yaml).toContain("name: yaml-app");
    expect(yaml).toContain("image: nginx");
  });
});
