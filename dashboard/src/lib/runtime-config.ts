import path from "path";

const DEFAULT_REPO_ROOT = path.resolve(process.cwd(), "..");

export const dashboardMode =
  process.env.DASHBOARD_MODE === "readonly" ? "readonly" : "readwrite";

export const isReadOnlyMode = dashboardMode === "readonly";

export const repoRoot = process.env.PAAS_REPO_ROOT || DEFAULT_REPO_ROOT;
export const kubernetesAuthMode =
  process.env.PAAS_K8S_AUTH_MODE === "incluster" ? "incluster" : "kubeconfig";

export const paasScriptPath =
  process.env.PAAS_SCRIPT_PATH ||
  path.join(repoRoot, "infra/scripts/paas/paas.sh");

export const contractsDir =
  process.env.PAAS_CONTRACTS_DIR ||
  path.join(repoRoot, "infra/platform-contract/examples");

const explicitKubeconfigPath = process.env.PAAS_KUBECONFIG_PATH;
export const kubeconfigPath =
  explicitKubeconfigPath
    ? explicitKubeconfigPath
    : kubernetesAuthMode === "incluster"
    ? ""
    : process.env.PAAS_KUBECONFIG_PATH ||
      path.join(repoRoot, ".kube/paas-dev-k3s.yaml");

export const auditDir =
  process.env.PAAS_AUDIT_DIR ||
  path.join(repoRoot, ".paas", "audit");
