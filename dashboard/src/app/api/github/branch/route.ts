import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { getDefaultBranch, getGitHubToken } from "@/lib/github";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const identity = await requireIdentity(request);
  if (!identity.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  // The token of the platform sees private repositories.
  if (!identity.roles.includes("platform-admin")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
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
