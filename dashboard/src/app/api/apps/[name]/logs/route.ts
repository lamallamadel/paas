import { NextResponse } from "next/server";
import { spawn } from "child_process";
import path from "path";
import { getAppLogs, getDefaultKubeconfig } from "@/lib/paas-cli";
import { getContractPath } from "@/lib/contracts";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const REPO_ROOT = path.resolve(process.cwd(), "..");
const PAAS_SCRIPT = path.join(REPO_ROOT, "infra/scripts/paas/paas.sh");

export async function GET(
  request: Request,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params;
  const url = new URL(request.url);
  const follow = url.searchParams.get("follow") === "true";
  const previous = url.searchParams.get("previous") === "true";

  if (!follow) {
    try {
      return NextResponse.json({
        output: getAppLogs(name, { previous }),
        previous,
      });
    } catch {
      return NextResponse.json({ error: "App not found" }, { status: 404 });
    }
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

      child = spawn(
        "bash",
        [PAAS_SCRIPT, "logs", absoluteContractPath, getDefaultKubeconfig(), "--follow"],
        {
          cwd: REPO_ROOT,
          env: {
            ...process.env,
            PATH: `${process.env.HOME}/bin:${process.env.PATH}`,
          },
          stdio: ["ignore", "pipe", "pipe"],
        }
      );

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
