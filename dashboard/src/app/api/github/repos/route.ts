import { NextResponse, type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { isGitHubConfigured, getGitHubToken, listUserRepos } from "@/lib/github";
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

  if (!isGitHubConfigured()) {
    return NextResponse.json({ repos: [], configured: false });
  }

  try {
    const repos = await listUserRepos(getGitHubToken()!);
    return NextResponse.json({ repos, configured: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to fetch repos";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
