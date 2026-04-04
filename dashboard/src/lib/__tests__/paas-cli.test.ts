import { describe, it, expect, vi, beforeEach } from "vitest";
import type { SpawnSyncReturns } from "child_process";

const MOCK_REPO = "/tmp/test-cli-repo";
const MOCK_CONTRACTS = `${MOCK_REPO}/infra/platform-contract/examples`;

// Mock child_process before importing paas-cli
const mockSpawnSync = vi.fn<() => SpawnSyncReturns<string>>();
vi.mock("child_process", () => ({
  spawnSync: (...args: unknown[]) => mockSpawnSync(...(args as [])),
}));

// Mock runtime-config with paths that pass the containment check
vi.mock("../runtime-config", () => ({
  contractsDir: "/tmp/test-cli-repo/infra/platform-contract/examples",
  repoRoot: "/tmp/test-cli-repo",
  kubeconfigPath: "/tmp/test-kubeconfig",
  paasScriptPath: "/tmp/test-cli-repo/infra/scripts/paas/paas.sh",
}));

// Mock contracts
vi.mock("../contracts", () => ({
  listContracts: () => [
    {
      name: "test-app",
      contractPath: "infra/platform-contract/examples/test-app.app.yaml",
    },
  ],
  getContractPath: (name: string) =>
    name === "test-app"
      ? "infra/platform-contract/examples/test-app.app.yaml"
      : null,
}));

import {
  getAppInfo,
  deployApp,
  restartApp,
  deleteApp,
  validateContract,
} from "../paas-cli";

function mockResult(stdout: string, exitCode = 0): SpawnSyncReturns<string> {
  return {
    stdout,
    stderr: "",
    status: exitCode,
    signal: null,
    pid: 0,
    output: [null, stdout, ""],
    error: undefined,
  };
}

beforeEach(() => {
  mockSpawnSync.mockReset();
});

describe("extractJson (via execJson)", () => {
  it("parses clean JSON from paas.sh output", () => {
    const payload = {
      name: "test-app",
      namespace: "project-test-app",
      image: "nginx:1.27",
      replicas: 1,
      port: 8080,
      host: "test-app.dev.local",
      url: "http://test-app.dev.local",
      profile: "default",
      contract: `${MOCK_CONTRACTS}/test-app.app.yaml`,
      status: "unknown",
      warnings: [],
      live: {
        deployments: [],
        pods: [],
        services: [],
        ingresses: [],
        pvcs: [],
      },
    };
    mockSpawnSync.mockReturnValue(mockResult(JSON.stringify(payload, null, 2)));

    const info = getAppInfo("test-app");
    expect(info.name).toBe("test-app");
    expect(info.namespace).toBe("project-test-app");
  });

  it("extracts JSON from output with leading noise", () => {
    const payload = { valid: true, errors: [] };
    const output =
      "== validating ==\nsome noise\n" + JSON.stringify(payload, null, 2);
    mockSpawnSync.mockReturnValue(mockResult(output));

    const result = validateContract(
      "infra/platform-contract/examples/test-app.app.yaml"
    );
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
  });
});

describe("deployApp", () => {
  it("returns structured result on success", () => {
    const payload = {
      name: "test-app",
      namespace: "project-test-app",
      success: true,
      output: "deployment.apps/test-app configured",
    };
    mockSpawnSync.mockReturnValue(mockResult(JSON.stringify(payload, null, 2)));

    const result = deployApp("test-app");
    expect(result.success).toBe(true);
    expect(result.name).toBe("test-app");
  });

  it("throws on non-zero exit code", () => {
    mockSpawnSync.mockReturnValue(mockResult("deploy error", 1));
    expect(() => deployApp("test-app")).toThrow();
  });
});

describe("restartApp", () => {
  it("returns structured result on success", () => {
    const payload = {
      name: "test-app",
      namespace: "project-test-app",
      success: true,
      output: "deployment.apps/test-app restarted",
    };
    mockSpawnSync.mockReturnValue(mockResult(JSON.stringify(payload, null, 2)));

    const result = restartApp("test-app");
    expect(result.success).toBe(true);
  });
});

describe("deleteApp", () => {
  it("returns structured result with purged flag", () => {
    const payload = {
      name: "test-app",
      namespace: "project-test-app",
      success: true,
      output: "deleted resources",
      purged: true,
    };
    mockSpawnSync.mockReturnValue(mockResult(JSON.stringify(payload, null, 2)));

    const result = deleteApp("test-app", { purge: true });
    expect(result.success).toBe(true);
    expect(result.purged).toBe(true);
  });
});
