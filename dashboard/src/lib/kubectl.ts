import { spawnSync } from "child_process";
import { repoRoot, kubeconfigPath } from "./runtime-config";

export function kubectlJson<T>(args: string[]): T {
  const full = kubeconfigPath
    ? ["--kubeconfig", kubeconfigPath, ...args]
    : args;

  const result = spawnSync("kubectl", full, {
    cwd: repoRoot,
    encoding: "utf-8",
    timeout: 10000,
  });

  if ((result.status ?? 1) !== 0) {
    throw new Error(result.stderr || result.stdout || "kubectl failed");
  }

  return JSON.parse(result.stdout) as T;
}
