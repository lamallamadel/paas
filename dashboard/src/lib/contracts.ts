import fs from "fs";
import path from "path";
import yaml from "js-yaml";
import type { ContractReference } from "./types";
import { contractsDir, repoRoot } from "./runtime-config";

export function listContracts(): ContractReference[] {
  if (!fs.existsSync(contractsDir)) return [];

  const files = fs
    .readdirSync(contractsDir)
    .filter((f) => f.endsWith(".app.yaml"));

  return files.flatMap((file) => {
    const filePath = path.join(contractsDir, file);
    const raw = fs.readFileSync(filePath, "utf-8");
    const contract = yaml.load(raw) as { name?: string } | null;

    if (!contract?.name) {
      return [];
    }

    return {
      name: contract.name,
      contractPath: path.relative(repoRoot, filePath),
    };
  });
}

export function getContractPath(name: string): string | null {
  const match = listContracts().find((contract) => contract.name === name);
  return match?.contractPath ?? null;
}
