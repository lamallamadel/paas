import { execSync } from "child_process";
import path from "path";

const REPO_ROOT = path.resolve(process.cwd(), "..");
const PAAS_SCRIPT = path.join(REPO_ROOT, "infra/scripts/paas/paas.sh");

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
  try {
    const stdout = execSync(`bash "${PAAS_SCRIPT}" ${args.join(" ")}`, {
      cwd: REPO_ROOT,
      encoding: "utf-8",
      timeout: 30000,
      stdio: ["pipe", "pipe", "pipe"],
      env: ENV,
    });
    return { stdout: stdout.trim(), stderr: "", exitCode: 0 };
  } catch (err: unknown) {
    const e = err as { stdout?: string; stderr?: string; status?: number };
    return {
      stdout: (e.stdout ?? "").toString().trim(),
      stderr: (e.stderr ?? "").toString().trim(),
      exitCode: e.status ?? 1,
    };
  }
}

export function validateContract(contractPath: string): {
  valid: boolean;
  errors: string[];
} {
  const absPath = path.resolve(REPO_ROOT, contractPath);
  const result = exec(["validate", absPath, "--output", "json"]);
  try {
    const lines = result.stdout.split("\n");
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i].trim();
      if (line.startsWith("{")) {
        return JSON.parse(line);
      }
    }
    return { valid: result.exitCode === 0, errors: [] };
  } catch {
    return {
      valid: result.exitCode === 0,
      errors: result.stderr ? [result.stderr] : [],
    };
  }
}

export function renderContract(contractPath: string): {
  outputDir: string;
  files: string[];
} {
  const absPath = path.resolve(REPO_ROOT, contractPath);
  const result = exec(["render", absPath, "--output", "json"]);
  try {
    const lines = result.stdout.split("\n");
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i].trim();
      if (line.startsWith("{")) {
        return JSON.parse(line);
      }
    }
    return { outputDir: "", files: [] };
  } catch {
    return { outputDir: "", files: [] };
  }
}

export function infoJson(contractPath: string): Record<string, unknown> | null {
  const absPath = path.resolve(REPO_ROOT, contractPath);
  const result = exec(["info", absPath, "--output", "json"]);
  try {
    return JSON.parse(result.stdout);
  } catch {
    return null;
  }
}
