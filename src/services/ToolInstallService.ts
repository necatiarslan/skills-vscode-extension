import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { logToOutput } from '../common/UI';
import { SKILL_LOCATION_CONFIG } from '../common/SkillLocationConfig';
import { discoveryRoots, InstallTarget, isPathInside, planInstall, sanitizeSegment } from '../common/SkillInstallPaths';
import { githubGetJson, githubGetRaw } from './GitHubClient';
import { gitHubContentService } from './GitHubContentService';
import { InstalledSkill, InstallMethod, InstallResult, ToolConfig } from './types';

/**
 * ToolInstallService - Handles tool detection and skill installation/uninstallation
 */
export class ToolInstallService {
  private static readonly CANONICAL_ROOT = SKILL_LOCATION_CONFIG.canonicalSkillRoot;
  private tools: Map<string, ToolConfig> = new Map();

  constructor() {
    this.initializeTools();
    this.detectTools();
  }

  /**
   * Initialize tool directory mappings
   */
  private initializeTools(): void {
    const toolConfigs: ToolConfig[] = SKILL_LOCATION_CONFIG.agents.map((agent) => ({
      name: agent.name,
      displayName: agent.displayName,
      globalDir: agent.globalSkillDir,
      canonicalDir: ToolInstallService.CANONICAL_ROOT,
      projectSkillDir: agent.projectSkillDir,
      isUniversal: agent.isUniversal,
      detectionPaths: agent.detectionPaths,
      hostNames: agent.hostNames,
      preferredInstallMode: agent.preferredInstallMode,
      installed: false
    }));

    for (const toolConfig of toolConfigs) {
      this.tools.set(toolConfig.name, toolConfig);
    }
  }

  /**
   * Detect which tools are installed on the system
   */
  public detectTools(): ToolConfig[] {
    const detected: ToolConfig[] = [];

    for (const [_, toolConfig] of this.tools) {
      const exists = toolConfig.detectionPaths.some((candidate) => fs.existsSync(candidate));
      toolConfig.installed = exists;

      if (exists) {
        detected.push(toolConfig);
        logToOutput(`[Tools] Detected: ${toolConfig.displayName} at ${toolConfig.globalDir}`);
      } else {
        logToOutput(`[Tools] Not found: ${toolConfig.displayName} (${toolConfig.globalDir})`);
      }
    }

    return detected;
  }

  /**
   * Get all configured tools
   */
  public getAllTools(): ToolConfig[] {
    return Array.from(this.tools.values());
  }

  /**
   * Get a specific tool config
   */
  public getTool(toolName: string): ToolConfig | null {
    return this.tools.get(toolName) || null;
  }

  /**
   * Discover managed skills in the global locations used by a tool.
   */
  public discoverGlobalSkills(toolName: string): InstalledSkill[] {
    const tool = this.tools.get(toolName);
    if (!tool) {
      throw new Error(`Unknown tool: ${toolName}`);
    }

    const discovered = new Map<string, InstalledSkill>();
    // Only scan folders this agent actually reads: non-universal agents (Claude Code, Windsurf)
    // do not see ~/.agents/skills, so skills left there must not show up as installed for them.
    const roots = discoveryRoots(tool, ToolInstallService.CANONICAL_ROOT);

    for (const root of roots) {
      if (!fs.existsSync(root)) {
        continue;
      }

      if (!fs.statSync(root).isDirectory()) {
        logToOutput(`[Skills Index] Skipping ${root}: not a directory`);
        continue;
      }

      for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
        // Hidden entries include staging/backup folders from in-progress installs.
        if (entry.name.startsWith('.')) {
          continue;
        }

        const localPath = path.join(root, entry.name);
        const skill = this.readDiscoveredSkill(entry, localPath);
        if (skill && !discovered.has(skill.skillId)) {
          discovered.set(skill.skillId, skill);
        }
      }
    }

    return Array.from(discovered.values());
  }

  /**
   * Read one skill folder's skill.json. Returns null (and logs) for anything unreadable,
   * so one broken folder never hides the rest of the list.
   */
  private readDiscoveredSkill(entry: fs.Dirent, localPath: string): InstalledSkill | null {
    let isDirectory = entry.isDirectory();
    if (!isDirectory && entry.isSymbolicLink()) {
      try {
        isDirectory = fs.statSync(localPath).isDirectory();
      } catch (error) {
        logToOutput(`[Skills Index] Skipping broken skill link ${localPath}: ${error instanceof Error ? error.message : String(error)}`);
        return null;
      }
    }

    if (!isDirectory) {
      return null;
    }

    const metadataPath = path.join(localPath, 'skill.json');
    if (!fs.existsSync(metadataPath)) {
      return null;
    }

    let record: Record<string, unknown>;
    try {
      const metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8')) as unknown;
      if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
        throw new Error('expected a JSON object');
      }
      record = metadata as Record<string, unknown>;
    } catch (error) {
      logToOutput(`[Skills Index] Skipping ${metadataPath}: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }

    const skillId = typeof record.id === 'string' ? record.id.trim() : '';
    if (!skillId) {
      logToOutput(`[Skills Index] Skipping ${metadataPath}: missing id`);
      return null;
    }

    const installedAtValue = typeof record.installed_at === 'string'
      ? Date.parse(record.installed_at)
      : Number.NaN;
    const commitSha = typeof record.commit_sha === 'string' ? record.commit_sha : '';

    return {
      skillId,
      name: typeof record.name === 'string' && record.name.trim() ? record.name.trim() : entry.name,
      author: typeof record.author === 'string' && record.author.trim()
        ? record.author.trim()
        : typeof record.owner === 'string' && record.owner.trim()
          ? record.owner.trim()
          : 'unknown',
      version: commitSha ? commitSha.slice(0, 7) : 'unknown',
      installedAt: Number.isNaN(installedAtValue) ? Date.now() : installedAtValue,
      localPath,
      sourceUrl: typeof record.github_url === 'string' ? record.github_url : undefined,
      sourceBranch: typeof record.branch === 'string' ? record.branch : undefined,
      sourcePath: typeof record.skill_path === 'string' ? record.skill_path : undefined
    };
  }

  /**
   * Resolve the current host where the extension is running.
   */
  public resolveCurrentTool(appName: string): ToolConfig {
    const normalized = appName.toLowerCase();

    for (const tool of this.tools.values()) {
      if (tool.hostNames.some((hostName) => normalized.includes(hostName))) {
        // If we're currently running inside this host, it is available by definition.
        tool.installed = true;
        return tool;
      }
    }

    const fallback = this.tools.get('vscode')!;
    fallback.installed = true;
    return fallback;
  }

  /**
   * Install a skill globally for a tool.
   */
  public async installSkill(
    toolName: string,
    skillId: string,
    skillName: string,
    githubUrl: string
  ): Promise<InstallResult> {
    return this.runInstall(toolName, skillId, skillName, githubUrl, {
      kind: 'global',
      canonicalRoot: ToolInstallService.CANONICAL_ROOT
    });
  }

  /**
   * Install a skill into a workspace. installDirectory is the agent's project skills folder,
   * e.g. <workspace>/.claude/skills or <workspace>/.agents/skills.
   */
  public async installSkillToDirectory(
    toolName: string,
    skillId: string,
    skillName: string,
    githubUrl: string,
    installDirectory: string
  ): Promise<InstallResult> {
    if (!installDirectory || installDirectory.trim().length === 0) {
      throw new Error('Install directory is required.');
    }

    return this.runInstall(toolName, skillId, skillName, githubUrl, {
      kind: 'workspace',
      skillsDir: path.resolve(installDirectory)
    });
  }

  /**
   * Uninstall a skill. For a linked global install (Claude Code, Windsurf) this also removes the shared copy
   * in ~/.agents/skills, unless another agent's folder still links to it; otherwise the skill would come back
   * on the next index refresh.
   */
  public async uninstallSkill(toolName: string, skillId: string, localPath: string): Promise<void> {
    try {
      const tool = this.requireTool(toolName);

      if (!this.pathExists(localPath)) {
        logToOutput(`[Uninstall] Path not found (already removed?): ${localPath}`);
        return;
      }

      const sharedCopy = this.findSharedCopy(tool, localPath);
      await this.removeInstallTarget(localPath);
      logToOutput(`[Uninstall] Removed ${localPath}`);

      if (sharedCopy && this.pathExists(sharedCopy) && !this.isLinkedFromOtherAgent(sharedCopy, localPath)) {
        await this.removeInstallTarget(sharedCopy);
        logToOutput(`[Uninstall] Removed shared copy ${sharedCopy}`);
      }

      logToOutput(`[Uninstall] Successfully uninstalled ${skillId}`);
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      logToOutput(`[ERROR] Uninstallation failed: ${errorMsg}`);
      throw error;
    }
  }

  private requireTool(toolName: string): ToolConfig {
    const tool = this.tools.get(toolName);
    if (!tool) {
      throw new Error(`Unknown tool: ${toolName}`);
    }

    // Refresh detection at install time in case the host/tool appeared after activation.
    if (!tool.installed) {
      tool.installed = tool.detectionPaths.some((candidate) => fs.existsSync(candidate));
    }

    return tool;
  }

  private async runInstall(
    toolName: string,
    skillId: string,
    skillName: string,
    githubUrl: string,
    target: InstallTarget
  ): Promise<InstallResult> {
    try {
      const tool = this.requireTool(toolName);
      if (!tool.installed) {
        throw new Error(`Tool ${tool.displayName} is not installed on this system`);
      }

      logToOutput(`[Install] Starting ${target.kind} install of ${skillName} for ${tool.displayName}`);
      const result = await this.installFromGithub(githubUrl, tool, skillId, skillName, target);
      logToOutput(`[Install] Successfully installed ${skillName} to ${result.installPath} (${result.installMethod})`);
      return result;
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      logToOutput(`[ERROR] Installation failed: ${errorMsg}`);
      throw error;
    }
  }

  private async installFromGithub(
    githubUrl: string,
    tool: ToolConfig,
    skillId: string,
    skillName: string,
    target: InstallTarget
  ): Promise<InstallResult> {
    const context = gitHubContentService.parseGitHubUrl(githubUrl);
    const metadata = await gitHubContentService.getRepoMetadata(context);
    const branch = context.branch === 'HEAD' ? metadata.defaultBranch : context.branch;
    const skillPath = await this.resolveSkillPath(context.owner, context.repo, branch, context.skillPath, skillName);
    const commitSha = await this.getLatestCommitSha(context.owner, context.repo, branch, skillPath);
    const plan = planInstall(tool, skillId, target);

    // Download into a staging folder and swap it in only once complete, so a failed
    // download (rate limit, network) never leaves the user without their existing copy.
    await this.replaceDirectoryAtomically(plan.canonicalPath, async (stagingPath) => {
      await this.downloadDirectory(context.owner, context.repo, branch, skillPath, stagingPath);
      await this.writeInstallMetadata(stagingPath, {
        skillId,
        skillName,
        githubUrl,
        owner: context.owner,
        repo: context.repo,
        branch,
        skillPath,
        commitSha
      });
    });

    const installMethod: InstallMethod = plan.needsLink
      ? await this.ensureLink(plan.canonicalPath, plan.installPath, tool.preferredInstallMode || 'symlink')
      : 'copy';

    return {
      tool,
      canonicalPath: plan.canonicalPath,
      installPath: plan.installPath,
      installMethod,
      version: commitSha ? commitSha.slice(0, 7) : 'unknown',
      source: {
        githubUrl,
        owner: context.owner,
        repo: context.repo,
        branch,
        skillPath
      }
    };
  }

  private async replaceDirectoryAtomically(targetPath: string, fill: (stagingPath: string) => Promise<void>): Promise<void> {
    const parent = path.dirname(targetPath);
    const baseName = path.basename(targetPath);
    const suffix = crypto.randomBytes(4).toString('hex');
    const stagingPath = path.join(parent, `.${baseName}.staging-${suffix}`);
    const backupPath = path.join(parent, `.${baseName}.backup-${suffix}`);

    await fs.promises.mkdir(stagingPath, { recursive: true });

    try {
      await fill(stagingPath);
    } catch (error) {
      await fs.promises.rm(stagingPath, { recursive: true, force: true });
      throw error;
    }

    const hadExisting = this.pathExists(targetPath);
    if (hadExisting) {
      await fs.promises.rename(targetPath, backupPath);
    }

    try {
      await fs.promises.rename(stagingPath, targetPath);
    } catch (error) {
      if (hadExisting) {
        await fs.promises.rename(backupPath, targetPath);
      }
      await fs.promises.rm(stagingPath, { recursive: true, force: true });
      throw error;
    }

    if (hadExisting) {
      await fs.promises.rm(backupPath, { recursive: true, force: true });
    }
  }

  /**
   * Make installPath point at canonicalPath. An existing link to the same place is kept.
   */
  private async ensureLink(canonicalPath: string, installPath: string, preferredMode: InstallMethod): Promise<InstallMethod> {
    if (this.pathExists(installPath)) {
      const stats = fs.lstatSync(installPath);
      if (stats.isSymbolicLink() && this.safeRealpath(installPath) === this.safeRealpath(canonicalPath)) {
        return 'symlink';
      }

      await this.removeInstallTarget(installPath);
    }

    await fs.promises.mkdir(path.dirname(installPath), { recursive: true });

    if (preferredMode === 'symlink' && await this.createSymlink(canonicalPath, installPath)) {
      return 'symlink';
    }

    logToOutput(`[Install] Symlink unavailable for ${installPath}; falling back to copy.`);
    await fs.promises.cp(canonicalPath, installPath, { recursive: true, force: true });
    return 'copy';
  }

  /**
   * The ~/.agents/skills copy behind a linked (or copied) global install of a non-universal agent.
   */
  private findSharedCopy(tool: ToolConfig, localPath: string): string | undefined {
    const canonicalRoot = this.safeRealpath(ToolInstallService.CANONICAL_ROOT);
    let candidate: string | undefined;

    if (fs.lstatSync(localPath).isSymbolicLink()) {
      candidate = this.safeRealpath(localPath);
    } else if (!tool.isUniversal && isPathInside(tool.globalDir, localPath)) {
      // Copy-mode install: only treat the shared folder as ours when both carry the same managed skill id,
      // so a hand-made folder with the same name in ~/.agents/skills is never touched.
      const shared = path.join(canonicalRoot, path.basename(localPath));
      const localId = this.readSkillId(localPath);
      if (localId && localId === this.readSkillId(shared)) {
        candidate = shared;
      }
    }

    if (!candidate || candidate === canonicalRoot || !isPathInside(canonicalRoot, candidate)) {
      return undefined;
    }

    return candidate;
  }

  private isLinkedFromOtherAgent(sharedCopy: string, removedPath: string): boolean {
    const baseName = path.basename(sharedCopy);
    for (const other of this.tools.values()) {
      if (other.isUniversal) {
        continue;
      }

      const candidate = path.join(other.globalDir, baseName);
      if (path.resolve(candidate) === path.resolve(removedPath) || !this.pathExists(candidate)) {
        continue;
      }

      if (fs.lstatSync(candidate).isSymbolicLink() && this.safeRealpath(candidate) === sharedCopy) {
        logToOutput(`[Uninstall] Keeping ${sharedCopy}: still linked from ${other.displayName}`);
        return true;
      }
    }

    return false;
  }

  private async getLatestCommitSha(owner: string, repo: string, branch: string, skillPath: string): Promise<string> {
    try {
      const query = new URLSearchParams({ sha: branch, per_page: '1' });
      if (skillPath) {
        query.set('path', skillPath);
      }

      const payload = await githubGetJson(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits?${query.toString()}`);
      const first = Array.isArray(payload) ? payload[0] as Record<string, unknown> | undefined : undefined;
      return typeof first?.sha === 'string' ? first.sha : '';
    } catch (error) {
      logToOutput(`[Install] Could not read latest commit for ${owner}/${repo}: ${error instanceof Error ? error.message : String(error)}`);
      return '';
    }
  }

  private async resolveSkillPath(
    owner: string,
    repo: string,
    branch: string,
    skillPath: string,
    skillName: string
  ): Promise<string> {
    if (skillPath && skillPath.trim().length > 0) {
      logToOutput(`[Install] Using explicit skill path: ${skillPath}`);
      return skillPath.trim().replace(/^\/+|\/+$/g, '');
    }

    logToOutput(`[Install] Resolving skill path from repository tree for ${owner}/${repo} (${branch})`);
    return this.findSkillDirectory(owner, repo, branch, skillName);
  }

  private async findSkillDirectory(owner: string, repo: string, branch: string, skillName: string): Promise<string> {
    logToOutput(`[Install] Searching for SKILL.md in ${owner}/${repo} (${branch})`);
    const payload = await githubGetJson(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(branch)}?recursive=1`
    );

    if (!payload || typeof payload !== 'object') {
      throw new Error('Unexpected GitHub tree response');
    }

    const record = payload as Record<string, unknown>;
    const tree = Array.isArray(record.tree) ? record.tree : [];
    const normalizedName = sanitizeSegment(skillName);
    const skillDirectories = tree
      .map((entry) => {
        if (!entry || typeof entry !== 'object') {
          return null;
        }

        const treeEntry = entry as Record<string, unknown>;
        const entryPath = typeof treeEntry.path === 'string' ? treeEntry.path : '';
        const entryType = typeof treeEntry.type === 'string' ? treeEntry.type : '';

        if (entryType !== 'blob' || (!entryPath.endsWith('/SKILL.md') && entryPath !== 'SKILL.md')) {
          return null;
        }

        return path.posix.dirname(entryPath) === '.' ? '' : path.posix.dirname(entryPath);
      })
      .filter((entry): entry is string => entry !== null);

    if (skillDirectories.length === 0) {
      throw new Error('No SKILL.md file found in the GitHub repository.');
    }

    const exactNameMatch = skillDirectories.find((candidate) => {
      const baseName = path.posix.basename(candidate || '/');
      return sanitizeSegment(baseName) === normalizedName;
    });

    if (exactNameMatch !== undefined) {
      logToOutput(`[Install] Resolved skill directory by exact name: ${exactNameMatch || '/'}`);
      return exactNameMatch;
    }

    if (skillDirectories.length === 1) {
      logToOutput(`[Install] Resolved single skill directory: ${skillDirectories[0] || '/'}`);
      return skillDirectories[0];
    }

    const skillsFolderMatch = skillDirectories.find((candidate) => candidate.includes('/skills/') || candidate.startsWith('skills/'));
    if (skillsFolderMatch !== undefined) {
      logToOutput(`[Install] Resolved skill directory by skills-folder heuristic: ${skillsFolderMatch}`);
      return skillsFolderMatch;
    }

    throw new Error('Could not determine which skill directory to install from this repository URL.');
  }

  private async downloadDirectory(
    owner: string,
    repo: string,
    branch: string,
    remotePath: string,
    localPath: string
  ): Promise<void> {
    logToOutput(`[Install] Downloading directory ${remotePath || '/'} from ${owner}/${repo}@${branch}`);
    const entries = await this.fetchDirectoryEntries(owner, repo, branch, remotePath);

    if (entries.length === 0) {
      throw new Error(`No files found at GitHub path ${remotePath}`);
    }

    for (const entry of entries) {
      const relativePath = path.posix.relative(remotePath, entry.path);
      const destinationPath = path.join(localPath, relativePath.split('/').join(path.sep));

      if (!relativePath || !isPathInside(localPath, destinationPath) || path.resolve(destinationPath) === path.resolve(localPath)) {
        throw new Error(`Refusing to write outside the skill folder: ${entry.path}`);
      }

      if (entry.type === 'dir') {
        await fs.promises.mkdir(destinationPath, { recursive: true });
        await this.downloadDirectory(owner, repo, branch, entry.path, destinationPath);
        continue;
      }

      if (!entry.downloadUrl) {
        throw new Error(`GitHub file is missing a download URL: ${entry.path}`);
      }

      await fs.promises.mkdir(path.dirname(destinationPath), { recursive: true });
      await fs.promises.writeFile(destinationPath, await githubGetRaw(entry.downloadUrl));
    }
  }

  private async fetchDirectoryEntries(owner: string, repo: string, branch: string, remotePath: string): Promise<Array<{ path: string; type: 'file' | 'dir'; downloadUrl?: string }>> {
    const endpointPath = remotePath
      .split('/')
      .filter((segment) => segment.length > 0)
      .map((segment) => encodeURIComponent(segment))
      .join('/');
    const endpoint = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${endpointPath}?ref=${encodeURIComponent(branch)}`;
    let payload: unknown;
    try {
      payload = await githubGetJson(endpoint);
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      logToOutput(`[ERROR] [Install] Failed fetching directory entries for ${owner}/${repo}:${remotePath || '/'} (${branch}): ${errorMsg}`);
      throw error;
    }

    if (!Array.isArray(payload)) {
      throw new Error(`Expected GitHub directory listing for ${remotePath}`);
    }

    const entries = payload
      .map((entry): { path: string; type: 'file' | 'dir'; downloadUrl?: string } | null => {
        if (!entry || typeof entry !== 'object') {
          return null;
        }

        const record = entry as Record<string, unknown>;
        const entryPath = typeof record.path === 'string' ? record.path : '';
        const type = record.type === 'dir' ? 'dir' : record.type === 'file' ? 'file' : null;
        const downloadUrl = typeof record.download_url === 'string' ? record.download_url : undefined;

        if (!entryPath || !type) {
          return null;
        }

        return { path: entryPath, type, downloadUrl };
      })
      .filter((entry) => entry !== null);

    logToOutput(`[Install] Listed ${entries.length} entries for ${remotePath || '/'} in ${owner}/${repo}@${branch}`);
    return entries;
  }

  private async createSymlink(targetPath: string, linkPath: string): Promise<boolean> {
    try {
      const linkParent = path.dirname(linkPath);
      await fs.promises.mkdir(linkParent, { recursive: true });
      const relativeTarget = path.relative(linkParent, targetPath);
      // Junctions need an absolute target on Windows.
      const isWindows = process.platform === 'win32';
      await fs.promises.symlink(isWindows ? targetPath : relativeTarget, linkPath, isWindows ? 'junction' : undefined);
      return true;
    } catch (error) {
      logToOutput(`[Install] Symlink creation failed for ${linkPath}: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }

  private async writeInstallMetadata(
    folder: string,
    info: {
      skillId: string;
      skillName: string;
      githubUrl: string;
      owner: string;
      repo: string;
      branch: string;
      skillPath: string;
      commitSha: string;
    }
  ): Promise<void> {
    const skillInfo = {
      id: info.skillId,
      name: info.skillName,
      github_url: info.githubUrl,
      installed_at: new Date().toISOString(),
      owner: info.owner,
      repo: info.repo,
      branch: info.branch,
      skill_path: info.skillPath,
      commit_sha: info.commitSha || undefined
    };

    await fs.promises.writeFile(path.join(folder, 'skill.json'), JSON.stringify(skillInfo, null, 2));
  }

  private readSkillId(folder: string): string | undefined {
    try {
      const record = JSON.parse(fs.readFileSync(path.join(folder, 'skill.json'), 'utf8')) as Record<string, unknown>;
      return typeof record.id === 'string' && record.id.trim() ? record.id.trim() : undefined;
    } catch {
      return undefined;
    }
  }

  /** existsSync follows links, so it misses broken symlinks; lstat does not. */
  private pathExists(targetPath: string): boolean {
    try {
      fs.lstatSync(targetPath);
      return true;
    } catch {
      return false;
    }
  }

  private safeRealpath(targetPath: string): string {
    try {
      return fs.realpathSync(targetPath);
    } catch {
      return path.resolve(targetPath);
    }
  }

  /**
   * Remove a folder, or just the link when targetPath is a symlink (fs.rm never follows links).
   */
  private async removeInstallTarget(targetPath: string): Promise<void> {
    await fs.promises.rm(targetPath, { recursive: true, force: true });
  }
}

// Export singleton instance
export const toolInstallService = new ToolInstallService();
