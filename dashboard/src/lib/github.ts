export interface GitHubRepo {
  full_name: string;
  html_url: string;
  default_branch: string;
  private: boolean;
  pushed_at: string;
  description: string | null;
}

export function getGitHubToken(): string | undefined {
  return process.env.GITHUB_TOKEN || undefined;
}

export function isGitHubConfigured(): boolean {
  const token = getGitHubToken();
  return Boolean(token && token !== "REPLACE_ME_GITHUB_TOKEN");
}

/**
 * Parse owner/repo from various GitHub URL formats:
 *  - https://github.com/owner/repo.git
 *  - https://github.com/owner/repo
 *  - git@github.com:owner/repo.git
 */
export function parseGitHubRepo(url: string): { owner: string; repo: string } | null {
  // HTTPS format
  const httpsMatch = url.match(
    /^https?:\/\/github\.com\/([^/]+)\/([^/.]+?)(?:\.git)?$/
  );
  if (httpsMatch) {
    return { owner: httpsMatch[1], repo: httpsMatch[2] };
  }

  // SSH format
  const sshMatch = url.match(/^git@github\.com:([^/]+)\/([^/.]+?)(?:\.git)?$/);
  if (sshMatch) {
    return { owner: sshMatch[1], repo: sshMatch[2] };
  }

  return null;
}

export async function listUserRepos(token: string): Promise<GitHubRepo[]> {
  const repos: GitHubRepo[] = [];
  let page = 1;
  const perPage = 100;
  const maxPages = 5;

  while (page <= maxPages) {
    const res = await fetch(
      `https://api.github.com/user/repos?sort=pushed&direction=desc&per_page=${perPage}&page=${page}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
        },
      }
    );

    if (!res.ok) {
      throw new Error(`GitHub API error: ${res.status}`);
    }

    const data = await res.json();
    if (!Array.isArray(data) || data.length === 0) break;

    for (const r of data) {
      repos.push({
        full_name: r.full_name,
        html_url: r.html_url,
        default_branch: r.default_branch,
        private: r.private,
        pushed_at: r.pushed_at,
        description: r.description,
      });
    }

    if (data.length < perPage) break;
    page++;
  }

  return repos;
}

export async function getDefaultBranch(
  repoUrl: string,
  token?: string
): Promise<string> {
  const parsed = parseGitHubRepo(repoUrl);
  if (!parsed) {
    throw new Error("Not a GitHub URL");
  }

  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(
    `https://api.github.com/repos/${parsed.owner}/${parsed.repo}`,
    { headers }
  );

  if (!res.ok) {
    throw new Error(`GitHub API error: ${res.status}`);
  }

  const data = await res.json();
  return data.default_branch;
}
