import * as path from 'path';

/**
 * Pure path logic for skill installs. Kept free of the vscode module so it can be unit tested.
 */

export interface InstallTool {
  isUniversal: boolean;
  /** Agent's own global skills folder, e.g. ~/.claude/skills. */
  globalDir: string;
}

export type InstallTarget =
  | { kind: 'global'; canonicalRoot: string }
  /** skillsDir is the agent's project skills folder inside the workspace, e.g. <ws>/.claude/skills. */
  | { kind: 'workspace'; skillsDir: string };

export interface InstallPlan {
  /** Folder the files are downloaded into. */
  canonicalPath: string;
  /** Folder the agent reads. Equal to canonicalPath when no link is needed. */
  installPath: string;
  /** True when installPath must be a symlink (or copy) pointing at canonicalPath. */
  needsLink: boolean;
}

/**
 * Lowercases and replaces anything outside [a-z0-9._-] so the id is safe as one folder name.
 */
export function sanitizeSegment(value: string): string {
  const cleaned = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[-.]+|-+$/g, '');

  return cleaned || 'skill';
}

/**
 * Global installs download into the shared root (~/.agents/skills). Universal agents read that root
 * directly; other agents (Claude Code, Windsurf) get a link from their own folder.
 * Workspace installs download straight into the agent's project skills folder: no links inside a repo.
 */
export function planInstall(tool: InstallTool, skillId: string, target: InstallTarget): InstallPlan {
  const id = sanitizeSegment(skillId);

  if (target.kind === 'workspace') {
    const installPath = path.join(path.resolve(target.skillsDir), id);
    return { canonicalPath: installPath, installPath, needsLink: false };
  }

  const canonicalPath = path.join(path.resolve(target.canonicalRoot), id);
  if (tool.isUniversal) {
    return { canonicalPath, installPath: canonicalPath, needsLink: false };
  }

  const installPath = path.join(path.resolve(tool.globalDir), id);
  return { canonicalPath, installPath, needsLink: installPath !== canonicalPath };
}

/**
 * Global folders an agent actually reads, so discovery lists only skills that agent can see.
 */
export function discoveryRoots(tool: InstallTool, canonicalRoot: string): string[] {
  const roots = [path.resolve(tool.globalDir)];
  if (tool.isUniversal) {
    roots.push(path.resolve(canonicalRoot));
  }

  return Array.from(new Set(roots));
}

/**
 * True when candidate is root itself or inside it.
 */
export function isPathInside(root: string, candidate: string): boolean {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}
