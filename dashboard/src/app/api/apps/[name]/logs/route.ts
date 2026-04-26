import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { canPerformAction, forbiddenActionResponse } from "@/lib/action-guard";
import { spawn } from "child_process";
import path from "path";
import { getAppLogs, getDefaultKubeconfig } from "@/lib/paas-cli";
import { getAppLogsStreamViaControlPlane, getAppLogsViaControlPlane } from "@/lib/control-plane-client";
import { invalidAppNameResponse } from "@/lib/validate-name";
import { getContractPath } from "@/lib/contracts";
import { paasScriptPath, repoRoot } from "@/lib/runtime-config";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const REPO_ROOT = repoRoot;
const PAAS_SCRIPT = paasScriptPath;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params;
  const bad = invalidAppNameResponse(name);
  if (bad) return bad;

  const identity = await requireIdentity(request);
  if (!identity.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!canPerformAction("logs", identity.roles)) {
    return NextResponse.json(forbiddenActionResponse("logs", identity.roles), { status: 403 });
  }
  const url = new URL(request.url);
  const follow = url.searchParams.get("follow") === "true";
  const previous = url.searchParams.get("previous") === "true";

  if (!follow) {
    try {
      const controlPlaneResult = await getAppLogsViaControlPlane(name, { previous }).catch(() => null);
      if (controlPlaneResult) {
        return NextResponse.json({
          ...controlPlaneResult,
          output:
            typeof controlPlaneResult.output === "string"
              ? controlPlaneResult.output
              : (controlPlaneResult.lines || []).join("\n"),
          previous,
        });
      }
      return NextResponse.json({
        output: getAppLogs(name, { previous }),
        previous,
      });
    } catch {
      return NextResponse.json({ error: "App not found" }, { status: 404 });
    }
  }

  const controlPlaneStream = await getAppLogsStreamViaControlPlane(name, { previous }).catch(() => null);
  if (controlPlaneStream) {
    return new Response(controlPlaneStream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  }

  const contractPath = getContractPath(name);
  if (!contractPath) {
    return NextResponse.json({ error: "App not found" }, { status: 404 });
  }

  const absoluteContractPath = path.resolve(REPO_ROOT, contractPath);
  const encoder = new TextEncoder();
  let child: ReturnType<typeof spawn> | null = null;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: string, payload: Record<string, unknown>) => {
        controller.enqueue(
          encoder.encode(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`)
        );
      };

      const args = [PAAS_SCRIPT, "logs", absoluteContractPath];
      const kubeconfig = getDefaultKubeconfig();
      if (kubeconfig) {
        args.push(kubeconfig);
      }
      args.push("--follow");

      child = spawn("bash", args, {
          cwd: REPO_ROOT,
          env: {
            ...process.env,
            PATH: `${process.env.HOME}/bin:${process.env.PATH}`,
          },
          stdio: ["ignore", "pipe", "pipe"],
        });

      let buffer = "";
      child.stdout?.on("data", (chunk: Buffer | string) => {
        buffer += chunk.toString();
        const parts = buffer.split(/\r?\n/);
        buffer = parts.pop() ?? "";
        for (const line of parts) {
          if (line.length > 0) {
            send("line", { line });
          }
        }
      });

      child.stderr?.on("data", (chunk: Buffer | string) => {
        const message = chunk.toString().trim();
        if (message) {
          send("error", { message });
        }
      });

      child.on("close", (code) => {
        if (buffer.trim()) {
          send("line", { line: buffer.trim() });
        }
        send("done", { code: code ?? 0 });
        controller.close();
      });
    },
    cancel() {
      child?.kill("SIGTERM");
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
