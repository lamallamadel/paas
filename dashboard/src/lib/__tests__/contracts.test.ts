import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "fs";
import path from "path";

// Mock runtime-config before importing contracts
vi.mock("../runtime-config", () => ({
  contractsDir: "/tmp/test-contracts",
  repoRoot: "/tmp/test-repo",
}));

import {
  listContracts,
  getContractPath,
  listProjectContracts,
  getProjectContractPath,
} from "../contracts";

const CONTRACTS_DIR = "/tmp/test-contracts";

beforeEach(() => {
  if (fs.existsSync(CONTRACTS_DIR)) {
    fs.rmSync(CONTRACTS_DIR, { recursive: true });
  }
  fs.mkdirSync(CONTRACTS_DIR, { recursive: true });
});

describe("listContracts", () => {
  it("returns empty when no contracts exist", () => {
    expect(listContracts()).toEqual([]);
  });

  it("returns contracts from .app.yaml files", () => {
    fs.writeFileSync(
      path.join(CONTRACTS_DIR, "my-app.app.yaml"),
      "name: my-app\nnamespace: project-my-app\nimage: nginx:latest\n"
    );
    const result = listContracts();
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe("my-app");
    expect(result[0].contractPath).toContain("my-app.app.yaml");
  });

  it("ignores non-.app.yaml files", () => {
    fs.writeFileSync(
      path.join(CONTRACTS_DIR, "readme.md"),
      "# Not a contract"
    );
    expect(listContracts()).toEqual([]);
  });

  it("skips files with invalid YAML", () => {
    fs.writeFileSync(
      path.join(CONTRACTS_DIR, "bad.app.yaml"),
      "{{invalid yaml"
    );
    expect(listContracts()).toEqual([]);
  });

  it("skips contracts without a name field", () => {
    fs.writeFileSync(
      path.join(CONTRACTS_DIR, "nameless.app.yaml"),
      "namespace: test\nimage: nginx\n"
    );
    expect(listContracts()).toEqual([]);
  });
});

describe("getContractPath", () => {
  it("returns path for existing contract", () => {
    fs.writeFileSync(
      path.join(CONTRACTS_DIR, "pilot.app.yaml"),
      "name: pilot\nnamespace: project-pilot\nimage: nginx\n"
    );
    const result = getContractPath("pilot");
    expect(result).toContain("pilot.app.yaml");
  });

  it("returns null for non-existent app", () => {
    expect(getContractPath("does-not-exist")).toBeNull();
  });
});

describe("listProjectContracts", () => {
  it("returns project contracts from .project.yaml files", () => {
    fs.writeFileSync(
      path.join(CONTRACTS_DIR, "my-proj.project.yaml"),
      "name: my-proj\nnamespace: project-my-proj\n"
    );
    const result = listProjectContracts();
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe("my-proj");
    expect(result[0].contractPath).toContain("my-proj.project.yaml");
  });
});

describe("getProjectContractPath", () => {
  it("returns path for existing project", () => {
    fs.writeFileSync(
      path.join(CONTRACTS_DIR, "target.project.yaml"),
      "name: target\n"
    );
    const result = getProjectContractPath("target");
    expect(result).toContain("target.project.yaml");
  });
});
