import fs from "fs";
import path from "path";
import yaml from "js-yaml";
import type { ContractReference } from "./types";

const REPO_ROOT = path.resolve(process.cwd(), "..");
const CONTRACTS_DIR = path.join(
  REPO_ROOT,
  "infra/platform-contract/examples"
);

export function listContracts(): ContractReference[] {
  if (!fs.existsSync(CONTRACTS_DIR)) return [];

  const files = fs
    .readdirSync(CONTRACTS_DIR)
    .filter((f) => f.endsWith(".app.yaml"));

  return files.flatMap((file) => {
    const filePath = path.join(CONTRACTS_DIR, file);
    const raw = fs.readFileSync(filePath, "utf-8");
    const contract = yaml.load(raw) as { name?: string } | null;

    if (!contract?.name) {
      return [];
    }

    return {
      name: contract.name,
      contractPath: path.relative(REPO_ROOT, filePath),
    };
  });
}

export function getContractPath(name: string): string | null {
  const match = listContracts().find((contract) => contract.name === name);
  return match?.contractPath ?? null;
}
