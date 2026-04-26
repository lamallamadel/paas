import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { isGitHubConfigured, getGitHubToken, listUserRepos } from "@/lib/github";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const identity = await requireIdentity(request);
  if (!identity.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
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
