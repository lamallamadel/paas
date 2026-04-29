import path from "path";

const DEFAULT_REPO_ROOT = path.resolve(process.cwd(), "..");

export const dashboardMode =
  process.env.DASHBOARD_MODE === "readonly" ? "readonly" : "readwrite";

export const isReadOnlyMode = dashboardMode === "readonly";

// LEGACY: These infra paths are still used by non-migrated local-exec or file-io routes.
export const repoRoot = process.env.PAAS_REPO_ROOT || DEFAULT_REPO_ROOT;
export const contractsDir =
  process.env.PAAS_CONTRACTS_DIR ||
  path.join(repoRoot, "infra/platform-contract/examples");
