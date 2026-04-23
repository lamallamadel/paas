import { spawnSync } from "child_process";
import path from "path";
import { repoRoot } from "./runtime-config";

const VALIDATOR = path.join(
  repoRoot,
  "infra/scripts/platform/validate-app-contract.py"
);

export interface ContractValidationResult {
  valid: boolean;
  errors: string[];
}

export function validateAppContractFile(tempFile: string): ContractValidationResult {
  const result = spawnSync("python3", [VALIDATOR, tempFile], {
    cwd: repoRoot,
    encoding: "utf-8",
    timeout: 10000,
    env: {
      ...process.env,
      PATH: `${process.env.HOME || "/home/ubuntu"}/bin:${process.env.PATH}`,
    },
  });

  if ((result.status ?? 1) === 0) {
    return { valid: true, errors: [] };
  }

  const errors = (result.stderr || result.stdout || "Validation failed")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  return { valid: false, errors };
}
