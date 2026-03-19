import fs from "fs";
import path from "path";
import yaml from "js-yaml";
import type { AppContract, AppInfo } from "./types";

const REPO_ROOT = path.resolve(process.cwd(), "..");
const CONTRACTS_DIR = path.join(
  REPO_ROOT,
  "infra/platform-contract/examples"
);

function detectProfile(contract: AppContract): "default" | "nginx" {
  const raw = contract as unknown as Record<string, unknown>;
  const mounts = raw.extraVolumeMounts as
    | Array<{ mountPath?: string }>
    | undefined;
  if (mounts?.some((m) => m.mountPath === "/var/cache/nginx")) {
    return "nginx";
  }
  return "default";
}

export function listContracts(): AppInfo[] {
  if (!fs.existsSync(CONTRACTS_DIR)) return [];

  const files = fs
    .readdirSync(CONTRACTS_DIR)
    .filter((f) => f.endsWith(".app.yaml"));

  return files.map((file) => {
    const filePath = path.join(CONTRACTS_DIR, file);
    const raw = fs.readFileSync(filePath, "utf-8");
    const contract = yaml.load(raw) as AppContract;

    const host = contract.ingress?.host || null;

    return {
      ...contract,
      url: host ? `http://${host}` : null,
      profile: detectProfile(contract),
      contractPath: path.relative(REPO_ROOT, filePath),
    };
  });
}

export function getContract(name: string): AppInfo | null {
  const apps = listContracts();
  return apps.find((a) => a.name === name) || null;
}
