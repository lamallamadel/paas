import { NextResponse } from "next/server";
import { readOnlyErrorResponse } from "@/lib/read-only";
import { isReadOnlyMode, repoRoot, kubeconfigPath } from "@/lib/runtime-config";
import { spawnSync } from "child_process";
import { canRestartModule } from "@/lib/execution-guard";
import { writeAuditLog } from "@/lib/audit-log";

export async function POST(req: Request) {
  if (isReadOnlyMode) {
    return NextResponse.json(readOnlyErrorResponse(), { status: 409 });
  }

  const body = await req.json();
  
const name = body?.name;
const dryRun = body?.dryRun === true;


  
if (!name) {

    
writeAuditLog({
  action: "restart",
  target: name,
  status: "success",
});

return NextResponse.json({
 error: "missing name" }, { status: 400 });
  }

  
  const guard = canRestartModule(name);
  if (!guard.allowed) {
    return NextResponse.json(
      { error: "forbidden", detail: guard.reason },
      { status: 403 }
    );
  }

  
  if (dryRun) {
    return NextResponse.json({
      status: "ok",
      message: `dry-run restart for ${name}`,
    });
  }

  const args = kubeconfigPath
    ? ["--kubeconfig", kubeconfigPath, "rollout", "restart", "deployment", name]
    : ["rollout", "restart", "deployment", name];

  const result = spawnSync("kubectl", args, {
    cwd: repoRoot,
    encoding: "utf-8",
    timeout: 10000,
  });

  
if ((result.status ?? 1) !== 0) {
    writeAuditLog({
      action: "restart",
      target: name,
      status: "failure",
      detail: result.stderr,
    });

    return NextResponse.json(
      {
        error: "restart failed",
        detail: result.stderr || result.stdout || "kubectl failed",
      },
      { status: 500 }
    );
  }

  
writeAuditLog({
  action: "restart",
  target: name,
  status: "success",
});

return NextResponse.json({

    status: "ok",
    message: `restart triggered for ${name}`,
  });
}
