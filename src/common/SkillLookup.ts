// Pure helpers (no vscode import) for finding one skill through SkillsMP search, so they can be unit tested.
//
// SkillsMP has no "get skill by id" endpoint: only /api/v1/skills/search, which matches keywords
// (searching for an id returns nothing). Every search, even an empty one, uses a unit of the daily allowance.
// So a lookup searches by the skill's folder name, narrowed to the GitHub owner, then matches exactly.

export interface SkillLookupHint {
  name?: string;
  githubUrl?: string;
}

export interface SkillLookupQuery {
  q: string;
  creator?: string;
}

interface GitHubLocation {
  owner: string;
  repo: string;
  /** Last path segment: the skill folder name, or the repo when the URL has no path. */
  folder: string;
}

/**
 * owner, repo and skill folder from a github.com URL such as
 * https://github.com/github/awesome-copilot/tree/main/skills/vscode-ext-commands
 */
export function parseGitHubLocation(githubUrl: string | undefined): GitHubLocation | null {
  if (!githubUrl) {
    return null;
  }

  let url: URL;
  try {
    url = new URL(githubUrl);
  } catch {
    return null;
  }

  const host = url.hostname.toLowerCase();
  if (host !== 'github.com' && host !== 'www.github.com') {
    return null;
  }

  const parts = url.pathname.split('/').filter((part) => part.length > 0).map((part) => decodeURIComponent(part));
  if (parts.length < 2) {
    return null;
  }

  const repo = parts[1].replace(/\.git$/, '');
  // /owner/repo/tree/<branch>/<path...>: the folder is the last path segment after the branch.
  const pathParts = (parts[2] === 'tree' || parts[2] === 'blob') ? parts.slice(4) : [];
  const last = pathParts[pathParts.length - 1];
  const folder = last && /^skill\.md$/i.test(last) ? pathParts[pathParts.length - 2] : last;

  return { owner: parts[0], repo, folder: folder || repo };
}

/**
 * The search to run for a skill, or null when there is nothing worth searching for
 * (an id alone never matches, so it is not used as a keyword).
 */
export function buildSkillLookupQuery(hint: SkillLookupHint): SkillLookupQuery | null {
  const location = parseGitHubLocation(hint.githubUrl);
  const keyword = (location?.folder || hint.name || '').trim();

  // SkillsMP rejects keywords without a letter or digit (INVALID_QUERY).
  if (!/[a-z0-9]/i.test(keyword)) {
    return location ? { q: '', creator: location.owner } : null;
  }

  return location ? { q: keyword, creator: location.owner } : { q: keyword };
}

/**
 * A search result is the skill we want when its id matches, or failing that its GitHub URL does.
 */
export function isSameSkill(
  candidate: { id: string; githubUrl?: string },
  skillId: string,
  hint: SkillLookupHint
): boolean {
  if (candidate.id === skillId) {
    return true;
  }

  return !!hint.githubUrl && !!candidate.githubUrl
    && normalizeGitHubUrl(candidate.githubUrl) === normalizeGitHubUrl(hint.githubUrl);
}

function normalizeGitHubUrl(value: string): string {
  return value.trim().toLowerCase().replace(/\.git$/, '').replace(/\/+$/, '');
}
