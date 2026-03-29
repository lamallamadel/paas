import { NextResponse } from "next/server";
import { spawnSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { buildContractYaml, type ContractDraftInput } from "@/lib/contract-draft";
import { repoRoot } from "@/lib/runtime-config";

export const dynamic = "force-dynamic";

const REPO_ROOT = repoRoot;
const VALIDATOR = path.join(
  REPO_ROOT,
  "infra/scripts/platform/validate-app-contract.py"
);

export async function POST(request: Request) {
  const body = (await request.json()) as ContractDraftInput;
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "dashboard-contract-"));
  const tempFile = path.join(tempDir, `${body.name || "draft"}.app.yaml`);

  try {
    const yaml = buildContractYaml(body);
    fs.writeFileSync(tempFile, yaml, "utf-8");

    const result = spawnSync("python3", [VALIDATOR, tempFile], {
      cwd: REPO_ROOT,
      encoding: "utf-8",
      timeout: 10000,
      env: {
        ...process.env,
        PATH: `${process.env.HOME}/bin:${process.env.PATH}`,
      },
    });

    if ((result.status ?? 1) === 0) {
      return NextResponse.json({ valid: true, errors: [], yaml });
    }

    const errors = (result.stderr || result.stdout || "Validation failed")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    return NextResponse.json({ valid: false, errors, yaml });
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}
