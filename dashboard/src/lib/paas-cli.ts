import { spawnSync } from "child_process";
import path from "path";
import { getContractPath, getProjectContractPath, listContracts } from "./contracts";
import type {
  ActionResult,
  AppDiffPayload,
  AppDoctorPayload,
  AppEventsPayload,
  AppInfo,
  AppStatusPayload,
  BuildResult,
  ContractReference,
  CreateResult,
  DescribeResult,
  LogsPayload,
  PodResult,
  ProjectInfo,
  ProjectListPayload,
  ProjectStatusPayload,
  RmResult,
  UrlResult,
  AppMetricsPayload,
  AppHealthPayload,
  ServiceInfoPayload,
  ServiceActionResult,
} from "./types";
import {
  contractsDir,
  kubeconfigPath,
  paasScriptPath,
  repoRoot,
} from "./runtime-config";

interface ExecResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

const HOME = process.env.HOME || "/home/ubuntu";
const ENV = {
  ...process.env,
  PATH: `${HOME}/bin:${process.env.PATH}`,
};

function exec(args: string[]): ExecResult {
  const result = spawnSync("bash", [paasScriptPath, ...args], {
    cwd: repoRoot,
    encoding: "utf-8",
    timeout: 300000,
    env: ENV,
  });

  return {
    stdout: (result.stdout ?? "").trim(),
    stderr: (result.stderr ?? "").trim(),
    exitCode: result.status ?? 1,
  };
}

function execText(
  args: string[],
  allowedExitCodes: number[] = [0, 2]
): ExecResult {
  const result = exec(args);
  if (!allowedExitCodes.includes(result.exitCode)) {
    throw new Error(result.stderr || result.stdout || `Command failed (${result.exitCode})`);
  }
  return result;
}

function extractJson<T>(output: string): T {
  const trimmed = output.trim();
  if (!trimmed) {
    throw new Error("Empty JSON output");
  }

  const lines = trimmed.split("\n");
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const candidate = lines.slice(index).join("\n").trim();
    if (!candidate.startsWith("{") && !candidate.startsWith("[")) {
      continue;
    }

    try {
      return JSON.parse(candidate) as T;
    } catch {
      // Try the next candidate.
    }
  }

  return JSON.parse(trimmed) as T;
}

function execJson<T>(
  args: string[],
  allowedExitCodes: number[] = [0, 2]
): T {
  const result = exec(args);
  if (!allowedExitCodes.includes(result.exitCode)) {
    throw new Error(result.stderr || result.stdout || `Command failed (${result.exitCode})`);
  }
  return extractJson<T>(result.stdout);
}

function withOutputJson(args: string[]): string[] {
  return [...args, "--output", "json"];
}

function withKubernetesContext(
  args: string[],
  kubeconfig: string = kubeconfigPath
): string[] {
  return kubeconfig ? [...args, kubeconfig] : args;
}

function resolveContractPath(contractOrName: string): string {
  let absPath: string;

  if (contractOrName.endsWith(".yaml") || contractOrName.endsWith(".yml")) {
    absPath = path.resolve(repoRoot, contractOrName);
  } else {
    const contractPath = getContractPath(contractOrName);
    if (!contractPath) {
      throw new Error(`App not found: ${contractOrName}`);
    }
    absPath = path.resolve(repoRoot, contractPath);
  }

  const resolvedContractsDir = path.resolve(contractsDir);
  if (!absPath.startsWith(resolvedContractsDir + path.sep) && absPath !== resolvedContractsDir) {
    throw new Error("Contract path escapes the contracts directory");
  }

  return absPath;
}

export function validateContract(contractPath: string): {
  valid: boolean;
  errors: string[];
} {
  const absPath = resolveContractPath(contractPath);
  return execJson(withOutputJson(["validate", absPath]), [0, 1]);
}

export function renderContract(contractPath: string): {
  outputDir: string;
  files: string[];
} {
  const absPath = resolveContractPath(contractPath);
  return execJson(withOutputJson(["render", absPath]));
}

export function getAppInfo(contractOrName: string): AppInfo {
  const absPath = resolveContractPath(contractOrName);
  return execJson<AppInfo>(withOutputJson(withKubernetesContext(["info", absPath])));
}

export function getAppStatus(contractOrName: string): AppStatusPayload {
  const absPath = resolveContractPath(contractOrName);
  return execJson<AppStatusPayload>(withOutputJson(withKubernetesContext(["status", absPath])));
}

export function getAppMetrics(contractOrName: string): AppMetricsPayload {
  const absPath = resolveContractPath(contractOrName);
  return execJson<AppMetricsPayload>(withOutputJson(withKubernetesContext(["metrics", absPath])));
}

export function getAppHealth(contractOrName: string): AppHealthPayload {
  const absPath = resolveContractPath(contractOrName);
  return execJson<AppHealthPayload>(withOutputJson(withKubernetesContext(["health", absPath])));
}

export function listApps(): AppInfo[] {
  const contracts = listContracts();
  return contracts
    .map((contract) => {
      try {
        return getAppInfo(contract.contractPath);
      } catch {
        return fallbackAppInfo(contract);
      }
    })
    .sort((left, right) => left.name.localeCompare(right.name));
}

export function getAppEvents(contractOrName: string): AppEventsPayload {
  const absPath = resolveContractPath(contractOrName);
  return execJson<AppEventsPayload>(withOutputJson(withKubernetesContext(["events", absPath])));
}

export function getAppLogs(
  contractOrName: string,
  options: { follow?: boolean; previous?: boolean } = {}
): LogsPayload | string {
  const absPath = resolveContractPath(contractOrName);
  if (options.follow) {
    // Follow mode stays text-based (streaming)
    const args = withKubernetesContext(["logs", absPath]);
    args.push("--follow");
    if (options.previous) args.push("--previous");
    return execText(args, [0]).stdout;
  }
  const args = withKubernetesContext(["logs", absPath]);
  if (options.previous) args.push("--previous");
  return execJson<LogsPayload>(withOutputJson(args));
}

export function getDefaultKubeconfig(): string {
  return kubeconfigPath;
}

export function getAppDiff(contractOrName: string): AppDiffPayload {
  const absPath = resolveContractPath(contractOrName);
  return execJson<AppDiffPayload>(
    withOutputJson(withKubernetesContext(["diff", absPath])),
    [0, 1, 2]
  );
}

export function getAppDoctor(contractOrName: string): AppDoctorPayload {
  const absPath = resolveContractPath(contractOrName);
  return execJson<AppDoctorPayload>(
    withOutputJson(withKubernetesContext(["doctor", absPath])),
    [0, 1, 2]
  );
}

export function deployApp(contractOrName: string): ActionResult {
  const absPath = resolveContractPath(contractOrName);
  return execJson<ActionResult>(
    withOutputJson(withKubernetesContext(["deploy", absPath])),
    [0, 1, 2]
  );
}

export function refreshApp(contractOrName: string): ActionResult {
  const absPath = resolveContractPath(contractOrName);
  return execJson<ActionResult>(
    withOutputJson(withKubernetesContext(["refresh", absPath])),
    [0, 1, 2]
  );
}

export function restartApp(contractOrName: string): ActionResult {
  const absPath = resolveContractPath(contractOrName);
  return execJson<ActionResult>(
    withOutputJson(withKubernetesContext(["restart", absPath])),
    [0, 1, 2]
  );
}

export function deleteApp(
  contractOrName: string,
  options: { purge?: boolean } = {}
): RmResult {
  const absPath = resolveContractPath(contractOrName);
  const args = withKubernetesContext(["rm", absPath]);
  if (options.purge) args.push("--purge");
  return execJson<RmResult>(withOutputJson(args));
}

function fallbackAppInfo(contract: ContractReference): AppInfo {
  const absPath = resolveContractPath(contract.contractPath);
  return {
    name: contract.name,
    namespace: "unknown",
    image: "unknown",
    replicas: 0,
    status: "unknown",
    warnings: ["Unable to resolve app info via CLI"],
    url: null,
    profile: "default",
    contract: absPath,
    live: {
      deployments: [],
      pods: [],
      services: [],
      ingresses: [],
      pvcs: [],
    },
  };
}

export function createApp(args: string[]): CreateResult {
  return execJson<CreateResult>(withOutputJson(["create", ...args]));
}

export function getAppPod(contractOrName: string): PodResult {
  const absPath = resolveContractPath(contractOrName);
  return execJson<PodResult>(
    withOutputJson(withKubernetesContext(["pod", absPath]))
  );
}

export function getAppDescribe(contractOrName: string): DescribeResult {
  const absPath = resolveContractPath(contractOrName);
  return execJson<DescribeResult>(
    withOutputJson(withKubernetesContext(["describe", absPath]))
  );
}

export function getAppUrl(contractOrName: string): UrlResult {
  const absPath = resolveContractPath(contractOrName);
  return execJson<UrlResult>(withOutputJson(["url", absPath]));
}

export function buildApp(contractOrName: string): BuildResult {
  const absPath = resolveContractPath(contractOrName);
  return execJson<BuildResult>(
    withOutputJson(withKubernetesContext(["build", absPath])),
    [0, 1]
  );
}

export function infoJson(contractPath: string): AppInfo | null {
  try {
    return getAppInfo(contractPath);
  } catch {
    return null;
  }
}

// ── Project commands ───────────────────────────────────────────────────

function resolveProjectPath(contractOrName: string): string {
  let absPath: string;

  if (contractOrName.endsWith(".yaml") || contractOrName.endsWith(".yml")) {
    absPath = path.resolve(repoRoot, contractOrName);
  } else {
    const contractPath = getProjectContractPath(contractOrName);
    if (!contractPath) {
      throw new Error(`Project not found: ${contractOrName}`);
    }
    absPath = path.resolve(repoRoot, contractPath);
  }

  const resolvedContractsDir = path.resolve(contractsDir);
  if (
    !absPath.startsWith(resolvedContractsDir + path.sep) &&
    absPath !== resolvedContractsDir
  ) {
    throw new Error("Contract path escapes the contracts directory");
  }

  return absPath;
}

export function listProjects(): ProjectListPayload {
  return execJson<ProjectListPayload>(
    withOutputJson(withKubernetesContext(["project", "list"]))
  );
}

export function getProjectInfo(contractOrName: string): ProjectInfo {
  const absPath = resolveProjectPath(contractOrName);
  return execJson<ProjectInfo>(
    withOutputJson(withKubernetesContext(["project", "info", absPath]))
  );
}

export function getProjectStatus(contractOrName: string): ProjectStatusPayload {
  const absPath = resolveProjectPath(contractOrName);
  return execJson<ProjectStatusPayload>(
    withOutputJson(withKubernetesContext(["project", "status", absPath]))
  );
}

export function getProjectEvents(
  contractOrName: string
): AppEventsPayload {
  const absPath = resolveProjectPath(contractOrName);
  return execJson<AppEventsPayload>(
    withOutputJson(withKubernetesContext(["project", "events", absPath]))
  );
}

export function getProjectDoctor(
  contractOrName: string
): AppDoctorPayload {
  const absPath = resolveProjectPath(contractOrName);
  return execJson<AppDoctorPayload>(
    withOutputJson(withKubernetesContext(["project", "doctor", absPath])),
    [0, 1, 2]
  );
}

export function getProjectDiff(
  contractOrName: string
): AppDiffPayload {
  const absPath = resolveProjectPath(contractOrName);
  return execJson<AppDiffPayload>(
    withOutputJson(withKubernetesContext(["project", "diff", absPath])),
    [0, 1, 2]
  );
}

export function deployProject(contractOrName: string): ActionResult {
  const absPath = resolveProjectPath(contractOrName);
  return execJson<ActionResult>(
    withOutputJson(withKubernetesContext(["project", "deploy", absPath]))
  );
}

export function deleteProject(
  contractOrName: string,
  options: { purge?: boolean } = {}
): RmResult {
  const absPath = resolveProjectPath(contractOrName);
  const args = withKubernetesContext(["project", "rm", absPath]);
  if (options.purge) args.push("--purge");
  return execJson<RmResult>(withOutputJson(args));
}

// ── Service commands ──────────────────────────────────────────────────

export function getServiceInfo(
  projectContractOrName: string,
  serviceType: string
): ServiceInfoPayload {
  const absPath = resolveProjectPath(projectContractOrName);
  return execJson<ServiceInfoPayload>(
    withOutputJson(withKubernetesContext(["project", "service-info", absPath, serviceType]))
  );
}

export function addService(
  projectContractOrName: string,
  serviceType: string,
  mode: string,
  extraArgs: string[] = []
): ServiceActionResult {
  const absPath = resolveProjectPath(projectContractOrName);
  return execJson<ServiceActionResult>(
    withOutputJson(withKubernetesContext(["project", "service-add", absPath, serviceType, mode, ...extraArgs]))
  );
}

export function removeService(
  projectContractOrName: string,
  serviceType: string
): ServiceActionResult {
  const absPath = resolveProjectPath(projectContractOrName);
  return execJson<ServiceActionResult>(
    withOutputJson(withKubernetesContext(["project", "service-remove", absPath, serviceType]))
  );
}

export function attachService(
  projectContractOrName: string,
  serviceType: string,
  appName: string,
  alias?: string,
  theme?: { login?: string; account?: string; email?: string }
): ServiceActionResult {
  const absPath = resolveProjectPath(projectContractOrName);
  const args = withKubernetesContext(["project", "service-attach", absPath, serviceType, appName]);
  if (alias) args.push(`--as=${alias}`);
  if (theme?.login) args.push(`--theme-login=${theme.login}`);
  if (theme?.account) args.push(`--theme-account=${theme.account}`);
  if (theme?.email) args.push(`--theme-email=${theme.email}`);
  return execJson<ServiceActionResult>(withOutputJson(args));
}

export function detachService(
  projectContractOrName: string,
  serviceType: string,
  appName: string
): ServiceActionResult {
  const absPath = resolveProjectPath(projectContractOrName);
  return execJson<ServiceActionResult>(
    withOutputJson(withKubernetesContext(["project", "service-detach", absPath, serviceType, appName]))
  );
}


export function createProject(name: string, profile?: string): CreateResult {
  const args = ["project", "create", name];
  if (profile && profile !== "default") {
    args.push("--profile", profile);
  }
  return execJson(withOutputJson(args));
}
