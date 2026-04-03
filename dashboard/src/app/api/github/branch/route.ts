import { NextResponse, type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { getDefaultBranch, getGitHubToken } from "@/lib/github";
import { authEnabled } from "@/lib/auth-enabled";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (authEnabled) {
    const token = await getToken({
      req: request,
      secret: process.env.NEXTAUTH_SECRET,
    });
    if (!token) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  const repo = request.nextUrl.searchParams.get("repo");
  if (!repo) {
    return NextResponse.json({ error: "repo query parameter required" }, { status: 400 });
  }

  try {
    const default_branch = await getDefaultBranch(repo, getGitHubToken());
    return NextResponse.json({ default_branch });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to detect branch";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
