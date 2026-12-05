"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.toolInstallService = exports.ToolInstallService = void 0;
const crypto = __importStar(require("crypto"));
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const UI_1 = require("../common/UI");
const SkillLocationConfig_1 = require("../common/SkillLocationConfig");
const SkillInstallPaths_1 = require("../common/SkillInstallPaths");
const GitHubClient_1 = require("./GitHubClient");
const GitHubContentService_1 = require("./GitHubContentService");
/**
 * ToolInstallService - Handles tool detection and skill installation/uninstallation
 */
class ToolInstallService {
    static CANONICAL_ROOT = SkillLocationConfig_1.SKILL_LOCATION_CONFIG.canonicalSkillRoot;
    tools = new Map();
    constructor() {
        this.initializeTools();
        this.detectTools();
    }
    /**
     * Initialize tool directory mappings
     */
    initializeTools() {
        const toolConfigs = SkillLocationConfig_1.SKILL_LOCATION_CONFIG.agents.map((agent) => ({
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
    detectTools() {
        const detected = [];
        for (const [_, toolConfig] of this.tools) {
            const exists = toolConfig.detectionPaths.some((candidate) => fs.existsSync(candidate));
            toolConfig.installed = exists;
            if (exists) {
                detected.push(toolConfig);
                (0, UI_1.logToOutput)(`[Tools] Detected: ${toolConfig.displayName} at ${toolConfig.globalDir}`);
            }
            else {
                (0, UI_1.logToOutput)(`[Tools] Not found: ${toolConfig.displayName} (${toolConfig.globalDir})`);
            }
        }
        return detected;
    }
    /**
     * Get all configured tools
     */
    getAllTools() {
        return Array.from(this.tools.values());
    }
    /**
     * Get a specific tool config
     */
    getTool(toolName) {
        return this.tools.get(toolName) || null;
    }
    /**
     * Discover managed skills in the global locations used by a tool.
     */
    discoverGlobalSkills(toolName) {
        const tool = this.tools.get(toolName);
        if (!tool) {
            throw new Error(`Unknown tool: ${toolName}`);
        }
        const discovered = new Map();
        // Only scan folders this agent actually reads: non-universal agents (Claude Code, Windsurf)
        // do not see ~/.agents/skills, so skills left there must not show up as installed for them.
        const roots = (0, SkillInstallPaths_1.discoveryRoots)(tool, ToolInstallService.CANONICAL_ROOT);
        for (const root of roots) {
            if (!fs.existsSync(root)) {
                continue;
            }
            if (!fs.statSync(root).isDirectory()) {
                (0, UI_1.logToOutput)(`[Skills Index] Skipping ${root}: not a directory`);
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
    readDiscoveredSkill(entry, localPath) {
        let isDirectory = entry.isDirectory();
        if (!isDirectory && entry.isSymbolicLink()) {
            try {
                isDirectory = fs.statSync(localPath).isDirectory();
            }
            catch (error) {
                (0, UI_1.logToOutput)(`[Skills Index] Skipping broken skill link ${localPath}: ${error instanceof Error ? error.message : String(error)}`);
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
        let record;
        try {
            const metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
            if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
                throw new Error('expected a JSON object');
            }
            record = metadata;
        }
        catch (error) {
            (0, UI_1.logToOutput)(`[Skills Index] Skipping ${metadataPath}: ${error instanceof Error ? error.message : String(error)}`);
            return null;
        }
        const skillId = typeof record.id === 'string' ? record.id.trim() : '';
        if (!skillId) {
            (0, UI_1.logToOutput)(`[Skills Index] Skipping ${metadataPath}: missing id`);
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
    resolveCurrentTool(appName) {
        const normalized = appName.toLowerCase();
        for (const tool of this.tools.values()) {
            if (tool.hostNames.some((hostName) => normalized.includes(hostName))) {
                // If we're currently running inside this host, it is available by definition.
                tool.installed = true;
                return tool;
            }
        }
        const fallback = this.tools.get('vscode');
        fallback.installed = true;
        return fallback;
    }
    /**
     * Install a skill globally for a tool.
     */
    async installSkill(toolName, skillId, skillName, githubUrl) {
        return this.runInstall(toolName, skillId, skillName, githubUrl, {
            kind: 'global',
            canonicalRoot: ToolInstallService.CANONICAL_ROOT
        });
    }
    /**
     * Install a skill into a workspace. installDirectory is the agent's project skills folder,
     * e.g. <workspace>/.claude/skills or <workspace>/.agents/skills.
     */
    async installSkillToDirectory(toolName, skillId, skillName, githubUrl, installDirectory) {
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
    async uninstallSkill(toolName, skillId, localPath) {
        try {
            const tool = this.requireTool(toolName);
            if (!this.pathExists(localPath)) {
                (0, UI_1.logToOutput)(`[Uninstall] Path not found (already removed?): ${localPath}`);
                return;
            }
            const sharedCopy = this.findSharedCopy(tool, localPath);
            await this.removeInstallTarget(localPath);
            (0, UI_1.logToOutput)(`[Uninstall] Removed ${localPath}`);
            if (sharedCopy && this.pathExists(sharedCopy) && !this.isLinkedFromOtherAgent(sharedCopy, localPath)) {
                await this.removeInstallTarget(sharedCopy);
                (0, UI_1.logToOutput)(`[Uninstall] Removed shared copy ${sharedCopy}`);
            }
            (0, UI_1.logToOutput)(`[Uninstall] Successfully uninstalled ${skillId}`);
        }
        catch (error) {
            const errorMsg = error instanceof Error ? error.message : String(error);
            (0, UI_1.logToOutput)(`[ERROR] Uninstallation failed: ${errorMsg}`);
            throw error;
        }
    }
    requireTool(toolName) {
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
    async runInstall(toolName, skillId, skillName, githubUrl, target) {
        try {
            const tool = this.requireTool(toolName);
            if (!tool.installed) {
                throw new Error(`Tool ${tool.displayName} is not installed on this system`);
            }
            (0, UI_1.logToOutput)(`[Install] Starting ${target.kind} install of ${skillName} for ${tool.displayName}`);
            const result = await this.installFromGithub(githubUrl, tool, skillId, skillName, target);
            (0, UI_1.logToOutput)(`[Install] Successfully installed ${skillName} to ${result.installPath} (${result.installMethod})`);
            return result;
        }
        catch (error) {
            const errorMsg = error instanceof Error ? error.message : String(error);
            (0, UI_1.logToOutput)(`[ERROR] Installation failed: ${errorMsg}`);
            throw error;
        }
    }
    async installFromGithub(githubUrl, tool, skillId, skillName, target) {
        const context = GitHubContentService_1.gitHubContentService.parseGitHubUrl(githubUrl);
        const metadata = await GitHubContentService_1.gitHubContentService.getRepoMetadata(context);
        const branch = context.branch === 'HEAD' ? metadata.defaultBranch : context.branch;
        const skillPath = await this.resolveSkillPath(context.owner, context.repo, branch, context.skillPath, skillName);
        const commitSha = await this.getLatestCommitSha(context.owner, context.repo, branch, skillPath);
        const plan = (0, SkillInstallPaths_1.planInstall)(tool, skillId, target);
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
        const installMethod = plan.needsLink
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
    async replaceDirectoryAtomically(targetPath, fill) {
        const parent = path.dirname(targetPath);
        const baseName = path.basename(targetPath);
        const suffix = crypto.randomBytes(4).toString('hex');
        const stagingPath = path.join(parent, `.${baseName}.staging-${suffix}`);
        const backupPath = path.join(parent, `.${baseName}.backup-${suffix}`);
        await fs.promises.mkdir(stagingPath, { recursive: true });
        try {
            await fill(stagingPath);
        }
        catch (error) {
            await fs.promises.rm(stagingPath, { recursive: true, force: true });
            throw error;
        }
        const hadExisting = this.pathExists(targetPath);
        if (hadExisting) {
            await fs.promises.rename(targetPath, backupPath);
        }
        try {
            await fs.promises.rename(stagingPath, targetPath);
        }
        catch (error) {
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
    async ensureLink(canonicalPath, installPath, preferredMode) {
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
        (0, UI_1.logToOutput)(`[Install] Symlink unavailable for ${installPath}; falling back to copy.`);
        await fs.promises.cp(canonicalPath, installPath, { recursive: true, force: true });
        return 'copy';
    }
    /**
     * The ~/.agents/skills copy behind a linked (or copied) global install of a non-universal agent.
     */
    findSharedCopy(tool, localPath) {
        const canonicalRoot = this.safeRealpath(ToolInstallService.CANONICAL_ROOT);
        let candidate;
        if (fs.lstatSync(localPath).isSymbolicLink()) {
            candidate = this.safeRealpath(localPath);
        }
        else if (!tool.isUniversal && (0, SkillInstallPaths_1.isPathInside)(tool.globalDir, localPath)) {
            // Copy-mode install: only treat the shared folder as ours when both carry the same managed skill id,
            // so a hand-made folder with the same name in ~/.agents/skills is never touched.
            const shared = path.join(canonicalRoot, path.basename(localPath));
            const localId = this.readSkillId(localPath);
            if (localId && localId === this.readSkillId(shared)) {
                candidate = shared;
            }
        }
        if (!candidate || candidate === canonicalRoot || !(0, SkillInstallPaths_1.isPathInside)(canonicalRoot, candidate)) {
            return undefined;
        }
        return candidate;
    }
    isLinkedFromOtherAgent(sharedCopy, removedPath) {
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
                (0, UI_1.logToOutput)(`[Uninstall] Keeping ${sharedCopy}: still linked from ${other.displayName}`);
                return true;
            }
        }
        return false;
    }
    async getLatestCommitSha(owner, repo, branch, skillPath) {
        try {
            const query = new URLSearchParams({ sha: branch, per_page: '1' });
            if (skillPath) {
                query.set('path', skillPath);
            }
            const payload = await (0, GitHubClient_1.githubGetJson)(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits?${query.toString()}`);
            const first = Array.isArray(payload) ? payload[0] : undefined;
            return typeof first?.sha === 'string' ? first.sha : '';
        }
        catch (error) {
            (0, UI_1.logToOutput)(`[Install] Could not read latest commit for ${owner}/${repo}: ${error instanceof Error ? error.message : String(error)}`);
            return '';
        }
    }
    async resolveSkillPath(owner, repo, branch, skillPath, skillName) {
        if (skillPath && skillPath.trim().length > 0) {
            (0, UI_1.logToOutput)(`[Install] Using explicit skill path: ${skillPath}`);
            return skillPath.trim().replace(/^\/+|\/+$/g, '');
        }
        (0, UI_1.logToOutput)(`[Install] Resolving skill path from repository tree for ${owner}/${repo} (${branch})`);
        return this.findSkillDirectory(owner, repo, branch, skillName);
    }
    async findSkillDirectory(owner, repo, branch, skillName) {
        (0, UI_1.logToOutput)(`[Install] Searching for SKILL.md in ${owner}/${repo} (${branch})`);
        const payload = await (0, GitHubClient_1.githubGetJson)(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(branch)}?recursive=1`);
        if (!payload || typeof payload !== 'object') {
            throw new Error('Unexpected GitHub tree response');
        }
        const record = payload;
        const tree = Array.isArray(record.tree) ? record.tree : [];
        const normalizedName = (0, SkillInstallPaths_1.sanitizeSegment)(skillName);
        const skillDirectories = tree
            .map((entry) => {
            if (!entry || typeof entry !== 'object') {
                return null;
            }
            const treeEntry = entry;
            const entryPath = typeof treeEntry.path === 'string' ? treeEntry.path : '';
            const entryType = typeof treeEntry.type === 'string' ? treeEntry.type : '';
            if (entryType !== 'blob' || (!entryPath.endsWith('/SKILL.md') && entryPath !== 'SKILL.md')) {
                return null;
            }
            return path.posix.dirname(entryPath) === '.' ? '' : path.posix.dirname(entryPath);
        })
            .filter((entry) => entry !== null);
        if (skillDirectories.length === 0) {
            throw new Error('No SKILL.md file found in the GitHub repository.');
        }
        const exactNameMatch = skillDirectories.find((candidate) => {
            const baseName = path.posix.basename(candidate || '/');
            return (0, SkillInstallPaths_1.sanitizeSegment)(baseName) === normalizedName;
        });
        if (exactNameMatch !== undefined) {
            (0, UI_1.logToOutput)(`[Install] Resolved skill directory by exact name: ${exactNameMatch || '/'}`);
            return exactNameMatch;
        }
        if (skillDirectories.length === 1) {
            (0, UI_1.logToOutput)(`[Install] Resolved single skill directory: ${skillDirectories[0] || '/'}`);
            return skillDirectories[0];
        }
        const skillsFolderMatch = skillDirectories.find((candidate) => candidate.includes('/skills/') || candidate.startsWith('skills/'));
        if (skillsFolderMatch !== undefined) {
            (0, UI_1.logToOutput)(`[Install] Resolved skill directory by skills-folder heuristic: ${skillsFolderMatch}`);
            return skillsFolderMatch;
        }
        throw new Error('Could not determine which skill directory to install from this repository URL.');
    }
    async downloadDirectory(owner, repo, branch, remotePath, localPath) {
        (0, UI_1.logToOutput)(`[Install] Downloading directory ${remotePath || '/'} from ${owner}/${repo}@${branch}`);
        const entries = await this.fetchDirectoryEntries(owner, repo, branch, remotePath);
        if (entries.length === 0) {
            throw new Error(`No files found at GitHub path ${remotePath}`);
        }
        for (const entry of entries) {
            const relativePath = path.posix.relative(remotePath, entry.path);
            const destinationPath = path.join(localPath, relativePath.split('/').join(path.sep));
            if (!relativePath || !(0, SkillInstallPaths_1.isPathInside)(localPath, destinationPath) || path.resolve(destinationPath) === path.resolve(localPath)) {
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
            await fs.promises.writeFile(destinationPath, await (0, GitHubClient_1.githubGetRaw)(entry.downloadUrl));
        }
    }
    async fetchDirectoryEntries(owner, repo, branch, remotePath) {
        const endpointPath = remotePath
            .split('/')
            .filter((segment) => segment.length > 0)
            .map((segment) => encodeURIComponent(segment))
            .join('/');
        const endpoint = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${endpointPath}?ref=${encodeURIComponent(branch)}`;
        let payload;
        try {
            payload = await (0, GitHubClient_1.githubGetJson)(endpoint);
        }
        catch (error) {
            const errorMsg = error instanceof Error ? error.message : String(error);
            (0, UI_1.logToOutput)(`[ERROR] [Install] Failed fetching directory entries for ${owner}/${repo}:${remotePath || '/'} (${branch}): ${errorMsg}`);
            throw error;
        }
        if (!Array.isArray(payload)) {
            throw new Error(`Expected GitHub directory listing for ${remotePath}`);
        }
        const entries = payload
            .map((entry) => {
            if (!entry || typeof entry !== 'object') {
                return null;
            }
            const record = entry;
            const entryPath = typeof record.path === 'string' ? record.path : '';
            const type = record.type === 'dir' ? 'dir' : record.type === 'file' ? 'file' : null;
            const downloadUrl = typeof record.download_url === 'string' ? record.download_url : undefined;
            if (!entryPath || !type) {
                return null;
            }
            return { path: entryPath, type, downloadUrl };
        })
            .filter((entry) => entry !== null);
        (0, UI_1.logToOutput)(`[Install] Listed ${entries.length} entries for ${remotePath || '/'} in ${owner}/${repo}@${branch}`);
        return entries;
    }
    async createSymlink(targetPath, linkPath) {
        try {
            const linkParent = path.dirname(linkPath);
            await fs.promises.mkdir(linkParent, { recursive: true });
            const relativeTarget = path.relative(linkParent, targetPath);
            // Junctions need an absolute target on Windows.
            const isWindows = process.platform === 'win32';
            await fs.promises.symlink(isWindows ? targetPath : relativeTarget, linkPath, isWindows ? 'junction' : undefined);
            return true;
        }
        catch (error) {
            (0, UI_1.logToOutput)(`[Install] Symlink creation failed for ${linkPath}: ${error instanceof Error ? error.message : String(error)}`);
            return false;
        }
    }
    async writeInstallMetadata(folder, info) {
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
    readSkillId(folder) {
        try {
            const record = JSON.parse(fs.readFileSync(path.join(folder, 'skill.json'), 'utf8'));
            return typeof record.id === 'string' && record.id.trim() ? record.id.trim() : undefined;
        }
        catch {
            return undefined;
        }
    }
    /** existsSync follows links, so it misses broken symlinks; lstat does not. */
    pathExists(targetPath) {
        try {
            fs.lstatSync(targetPath);
            return true;
        }
        catch {
            return false;
        }
    }
    safeRealpath(targetPath) {
        try {
            return fs.realpathSync(targetPath);
        }
        catch {
            return path.resolve(targetPath);
        }
    }
    /**
     * Remove a folder, or just the link when targetPath is a symlink (fs.rm never follows links).
     */
    async removeInstallTarget(targetPath) {
        await fs.promises.rm(targetPath, { recursive: true, force: true });
    }
}
exports.ToolInstallService = ToolInstallService;
// Export singleton instance
exports.toolInstallService = new ToolInstallService();
//# sourceMappingURL=ToolInstallService.js.map