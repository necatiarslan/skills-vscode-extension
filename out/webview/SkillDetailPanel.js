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
exports.SkillDetailPanel = void 0;
const vscode = __importStar(require("vscode"));
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const SkillLocationConfig_1 = require("../common/SkillLocationConfig");
const SkillInstallPaths_1 = require("../common/SkillInstallPaths");
const UI_1 = require("../common/UI");
const SkillEmoji_1 = require("../common/SkillEmoji");
const services_1 = require("../services");
const SkillsStorageService_1 = require("../services/SkillsStorageService");
const SkillsPanel_1 = require("./SkillsPanel");
const WebviewAssets_1 = require("./WebviewAssets");
class SkillDetailPanel {
    static currentPanel;
    panel;
    extensionUri;
    currentToolName;
    currentToolDisplayName;
    disposables = [];
    skill;
    static MAX_LOCAL_PREVIEW_BYTES = 100_000;
    constructor(panel, extensionUri, skill, currentToolName, currentToolDisplayName) {
        this.panel = panel;
        this.extensionUri = extensionUri;
        this.skill = skill;
        this.currentToolName = currentToolName;
        this.currentToolDisplayName = currentToolDisplayName;
        this.panel.onDidDispose(() => this.dispose(), null, this.disposables);
        this.panel.webview.onDidReceiveMessage((message) => this.handleWebviewMessage(message), null, this.disposables);
    }
    static async createOrShow(extensionUri, skill, currentToolName, currentToolDisplayName) {
        const column = vscode.ViewColumn.Active;
        if (SkillDetailPanel.currentPanel) {
            SkillDetailPanel.currentPanel.skill = skill;
            SkillDetailPanel.currentPanel.panel.title = `Skill: ${skill.name}`;
            SkillDetailPanel.currentPanel.panel.reveal(column);
            await SkillDetailPanel.currentPanel.render();
            return;
        }
        const panel = vscode.window.createWebviewPanel('skillDetail', `Skill: ${skill.name}`, column, {
            enableScripts: true,
            enableForms: true,
            retainContextWhenHidden: true,
            localResourceRoots: (0, WebviewAssets_1.getLocalResourceRoots)(extensionUri)
        });
        SkillDetailPanel.currentPanel = new SkillDetailPanel(panel, extensionUri, skill, currentToolName, currentToolDisplayName);
        await SkillDetailPanel.currentPanel.render();
        (0, UI_1.logToOutput)(`[Webview] Skill detail opened: ${skill.name}`);
    }
    dispose() {
        SkillDetailPanel.currentPanel = undefined;
        while (this.disposables.length > 0) {
            const disposable = this.disposables.pop();
            disposable?.dispose();
        }
    }
    async render() {
        const detailPayload = await this.createSkillDetailPayload(this.skill);
        const installedSkill = (0, SkillsStorageService_1.getStorageService)().getInstalledSkill(this.currentToolName, this.skill.id);
        this.panel.webview.html = this.getHtmlContent(detailPayload, !!installedSkill);
        if (!detailPayload.repoLoaded) {
            void this.sendRepoMetadataInBackground(detailPayload.repoContext, detailPayload.skill.id);
        }
    }
    /**
     * Star, fork and issue counts for a panel that opened from local data. Fetched after the panel is
     * visible; a failure is only logged, since the Repository tab reports GitHub problems when opened.
     */
    async sendRepoMetadataInBackground(context, skillId) {
        if (!context.owner || !context.repo) {
            return;
        }
        try {
            const metadata = await services_1.gitHubContentService.getRepoMetadata(context);
            if (this.skill.id === skillId) {
                this.postMessage({ type: 'repoMetadata', metadata });
            }
        }
        catch (error) {
            (0, UI_1.logToOutput)(`[SkillDetail] Repository stats unavailable for ${context.owner}/${context.repo}: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    /**
     * First load of the Repository tab for a panel that opened from local data.
     */
    async handleLoadRepository() {
        const repo = await this.loadRepositoryData(this.skill);
        this.postMessage({
            type: 'repository',
            context: repo.context,
            metadata: repo.metadata,
            directory: repo.initialDirectory,
            preview: repo.initialPreview || null,
            error: repo.error || null
        });
    }
    async handleWebviewMessage(message) {
        (0, UI_1.logToOutput)(`[SkillDetail] Message received: ${message.type}`);
        switch (message.type) {
            case 'loadRepository':
                await this.handleLoadRepository();
                break;
            case 'loadRepoPath':
                await this.handleLoadRepoPath(message.context, message.path);
                break;
            case 'openRepoFile':
                await this.handleOpenRepoFile(message.context, message.path);
                break;
            case 'loadLocalPath':
                await this.handleLoadLocalPath(message.skillId, message.path);
                break;
            case 'openLocalFile':
                await this.handleOpenLocalFile(message.skillId, message.path);
                break;
            case 'openExternal':
                await this.handleOpenExternal(message.url);
                break;
            case 'openInstalledFolder':
                await this.handleOpenInstalledFolder(message.skillId, message.localPath);
                break;
            case 'openSkillLocation':
                await this.handleOpenSkillLocation(message.skillId);
                break;
            case 'install':
                await this.handleInstall(message.skillId, message.skillName, message.githubUrl);
                break;
            case 'installWorkspace':
                await this.handleInstallWorkspace(message.skillId, message.skillName, message.githubUrl);
                break;
            case 'uninstall':
                await this.handleUninstall(message.skillId);
                break;
            case 'update':
                await this.handleUpdate(message.skillId, message.skillName, message.githubUrl);
                break;
            case 'checkForUpdates':
                await this.handleCheckForUpdates(message.skillId, message.skillName, message.githubUrl);
                break;
            default:
                (0, UI_1.logToOutput)(`[SkillDetail] Unknown message type: ${message.type}`);
        }
    }
    async handleCheckForUpdates(skillId, skillName, githubUrl) {
        (0, UI_1.logToOutput)(`[SkillDetail] Checking for updates: ${skillId}`);
        try {
            const installed = (0, SkillsStorageService_1.getStorageService)().getInstalledSkill(this.currentToolName, skillId);
            if (!installed?.localPath) {
                throw new Error('Skill is not installed locally.');
            }
            if (!fs.existsSync(installed.localPath)) {
                throw new Error('Local skill folder does not exist.');
            }
            const localSkillMarkdown = await this.readLocalSkillMarkdown(installed.localPath);
            if (!localSkillMarkdown) {
                throw new Error('Local SKILL.md file was not found.');
            }
            const sourceUrl = githubUrl || this.skill.githubUrl;
            if (!sourceUrl) {
                throw new Error('GitHub URL is not available for this skill.');
            }
            const repoContext = services_1.gitHubContentService.parseGitHubUrl(sourceUrl);
            const repoMetadata = await services_1.gitHubContentService.getRepoMetadata(repoContext);
            const resolvedContext = {
                ...repoContext,
                branch: repoContext.branch === 'HEAD' ? repoMetadata.defaultBranch : repoContext.branch
            };
            const repoSkillMarkdown = await this.readRepositorySkillMarkdown(resolvedContext);
            if (!repoSkillMarkdown) {
                throw new Error('Repository SKILL.md file was not found.');
            }
            const localNormalized = this.normalizeMarkdown(localSkillMarkdown);
            const remoteNormalized = this.normalizeMarkdown(repoSkillMarkdown);
            if (localNormalized === remoteNormalized) {
                const upToDateMessage = 'No updates found. Local SKILL.md matches the repository version.';
                await vscode.window.showInformationMessage(upToDateMessage);
                this.postMessage({
                    type: 'checkForUpdatesResult',
                    skillId,
                    success: true,
                    isUpdateAvailable: false,
                    updateTriggered: false,
                    message: upToDateMessage,
                    error: null
                });
                return;
            }
            const updateChoice = await vscode.window.showInformationMessage(`${skillName || skillId} has a newer SKILL.md in the repository. Do you want to update now?`, 'Update', 'Later');
            const shouldUpdate = updateChoice === 'Update';
            this.postMessage({
                type: 'checkForUpdatesResult',
                skillId,
                success: true,
                isUpdateAvailable: true,
                updateTriggered: shouldUpdate,
                message: shouldUpdate
                    ? 'Update available. Updating now...'
                    : 'Update available. You can update when ready.',
                error: null
            });
            if (shouldUpdate) {
                await this.handleUpdate(skillId, skillName || this.skill.name, sourceUrl);
            }
        }
        catch (error) {
            const errorMsg = error instanceof Error ? error.message : String(error);
            (0, UI_1.logToOutput)(`[ERROR] [SkillDetail] Check for updates failed for ${skillId}: ${errorMsg}`);
            this.postMessage({
                type: 'checkForUpdatesResult',
                skillId,
                success: false,
                isUpdateAvailable: false,
                updateTriggered: false,
                message: null,
                error: errorMsg
            });
        }
    }
    async handleLoadRepoPath(context, path) {
        (0, UI_1.logToOutput)(`[SkillDetail] Loading repository path: ${path || '/'} for ${context.owner}/${context.repo}`);
        try {
            const directory = await services_1.gitHubContentService.listDirectory(context, path);
            (0, UI_1.logToOutput)(`[SkillDetail] Loaded repository path: ${path || '/'} (${directory.entries.length} entries)`);
            this.postMessage({ type: 'repoDirectory', directory, error: null });
        }
        catch (error) {
            const errorMsg = error instanceof Error ? error.message : String(error);
            (0, UI_1.logToOutput)(`[ERROR] [SkillDetail] Failed loading repository path ${path || '/'}: ${errorMsg}`);
            this.postMessage({ type: 'repoDirectory', directory: null, error: errorMsg });
        }
    }
    async handleOpenRepoFile(context, path) {
        (0, UI_1.logToOutput)(`[SkillDetail] Opening repository file: ${path || '(unknown)'}`);
        try {
            const preview = await services_1.gitHubContentService.getFilePreview(context, path);
            (0, UI_1.logToOutput)(`[SkillDetail] Opened repository file: ${preview.path}`);
            this.postMessage({ type: 'filePreview', preview, error: null });
        }
        catch (error) {
            const errorMsg = error instanceof Error ? error.message : String(error);
            (0, UI_1.logToOutput)(`[ERROR] [SkillDetail] Failed opening repository file ${path || '(unknown)'}: ${errorMsg}`);
            this.postMessage({ type: 'filePreview', preview: null, error: errorMsg });
        }
    }
    async handleLoadLocalPath(skillId, localPath) {
        (0, UI_1.logToOutput)(`[SkillDetail] Loading local path: ${localPath || '/'} for ${skillId}`);
        try {
            const rootPath = this.getInstalledSkillRoot(skillId);
            const directory = await this.listLocalDirectory(rootPath, localPath || '');
            (0, UI_1.logToOutput)(`[SkillDetail] Loaded local path: ${localPath || '/'} (${directory.entries.length} entries)`);
            this.postMessage({ type: 'localDirectory', directory, error: null });
        }
        catch (error) {
            const errorMsg = error instanceof Error ? error.message : String(error);
            (0, UI_1.logToOutput)(`[ERROR] [SkillDetail] Failed loading local path ${localPath || '/'} for ${skillId}: ${errorMsg}`);
            this.postMessage({ type: 'localDirectory', directory: null, error: errorMsg });
        }
    }
    async handleOpenLocalFile(skillId, localPath) {
        (0, UI_1.logToOutput)(`[SkillDetail] Opening local file: ${localPath || '(unknown)'} for ${skillId}`);
        try {
            const rootPath = this.getInstalledSkillRoot(skillId);
            const preview = await this.getLocalFilePreview(rootPath, localPath || '');
            (0, UI_1.logToOutput)(`[SkillDetail] Opened local file: ${preview.path}`);
            this.postMessage({ type: 'localFilePreview', preview, error: null });
        }
        catch (error) {
            const errorMsg = error instanceof Error ? error.message : String(error);
            (0, UI_1.logToOutput)(`[ERROR] [SkillDetail] Failed opening local file ${localPath || '(unknown)'} for ${skillId}: ${errorMsg}`);
            this.postMessage({ type: 'localFilePreview', preview: null, error: errorMsg });
        }
    }
    async handleOpenExternal(url) {
        if (!url) {
            return;
        }
        try {
            (0, UI_1.logToOutput)(`[SkillDetail] Opening external URL: ${url}`);
            await vscode.env.openExternal(vscode.Uri.parse(url));
            (0, UI_1.logToOutput)(`[SkillDetail] Opened external URL: ${url}`);
        }
        catch (error) {
            const errorMsg = error instanceof Error ? error.message : String(error);
            (0, UI_1.logToOutput)(`[ERROR] [SkillDetail] Failed opening external URL ${url}: ${errorMsg}`);
            this.postMessage({ type: 'externalOpenResult', success: false, error: errorMsg });
        }
    }
    async handleInstall(skillId, skillName, githubUrl) {
        (0, UI_1.logToOutput)(`[SkillDetail] Installing skill ${skillId} (${skillName}) to ${this.currentToolName}`);
        try {
            const installResult = await services_1.toolInstallService.installSkill(this.currentToolName, skillId, skillName, githubUrl);
            await (0, SkillsStorageService_1.getStorageService)().addInstalled(this.currentToolName, skillId, skillName, 'unknown', installResult.version, installResult);
            const localSkillMarkdown = await this.readLocalSkillMarkdown(installResult.installPath);
            const localRootDirectory = await this.listLocalDirectory(installResult.installPath, '');
            SkillsPanel_1.SkillsPanel.Current?.refreshInstalledSkills();
            (0, UI_1.logToOutput)(`[SkillDetail] Install completed for ${skillId} at ${installResult.installPath}`);
            this.postMessage({
                type: 'installResult',
                skillId,
                toolName: this.currentToolName,
                toolDisplayName: this.currentToolDisplayName,
                success: true,
                localPath: installResult.installPath,
                localSkillMarkdown,
                localRootDirectory,
                error: null
            });
        }
        catch (error) {
            const errorMsg = error instanceof Error ? error.message : String(error);
            (0, UI_1.logToOutput)(`[ERROR] [SkillDetail] Install failed for ${skillId}: ${errorMsg}`);
            this.postMessage({
                type: 'installResult',
                skillId,
                toolName: this.currentToolName,
                toolDisplayName: this.currentToolDisplayName,
                success: false,
                error: errorMsg
            });
        }
    }
    async handleInstallWorkspace(skillId, skillName, githubUrl) {
        (0, UI_1.logToOutput)(`[SkillDetail] Installing skill ${skillId} (${skillName}) to workspace`);
        try {
            const workspaceInstallDir = this.getWorkspaceInstallDirectory();
            const installResult = await services_1.toolInstallService.installSkillToDirectory(this.currentToolName, skillId, skillName, githubUrl, workspaceInstallDir);
            await (0, SkillsStorageService_1.getStorageService)().addInstalled(this.currentToolName, skillId, skillName, 'unknown', installResult.version, installResult);
            const localSkillMarkdown = await this.readLocalSkillMarkdown(installResult.installPath);
            const localRootDirectory = await this.listLocalDirectory(installResult.installPath, '');
            SkillsPanel_1.SkillsPanel.Current?.refreshInstalledSkills();
            (0, UI_1.logToOutput)(`[SkillDetail] Workspace install completed for ${skillId} at ${installResult.installPath}`);
            this.postMessage({
                type: 'installResult',
                skillId,
                toolName: this.currentToolName,
                toolDisplayName: this.currentToolDisplayName,
                success: true,
                localPath: installResult.installPath,
                localSkillMarkdown,
                localRootDirectory,
                error: null
            });
        }
        catch (error) {
            const errorMsg = error instanceof Error ? error.message : String(error);
            (0, UI_1.logToOutput)(`[ERROR] [SkillDetail] Workspace install failed for ${skillId}: ${errorMsg}`);
            this.postMessage({
                type: 'installResult',
                skillId,
                toolName: this.currentToolName,
                toolDisplayName: this.currentToolDisplayName,
                success: false,
                error: errorMsg
            });
        }
    }
    async handleUninstall(skillId) {
        (0, UI_1.logToOutput)(`[SkillDetail] Uninstalling skill ${skillId} from ${this.currentToolName}`);
        try {
            const installed = (0, SkillsStorageService_1.getStorageService)().getInstalledSkill(this.currentToolName, skillId);
            if (!installed) {
                throw new Error('Skill not found in storage');
            }
            await services_1.toolInstallService.uninstallSkill(this.currentToolName, skillId, installed.localPath);
            await (0, SkillsStorageService_1.getStorageService)().removeInstalled(this.currentToolName, skillId);
            SkillsPanel_1.SkillsPanel.Current?.refreshInstalledSkills();
            (0, UI_1.logToOutput)(`[SkillDetail] Uninstall completed for ${skillId}`);
            this.postMessage({
                type: 'uninstallResult',
                skillId,
                toolName: this.currentToolName,
                toolDisplayName: this.currentToolDisplayName,
                success: true,
                error: null
            });
        }
        catch (error) {
            const errorMsg = error instanceof Error ? error.message : String(error);
            (0, UI_1.logToOutput)(`[ERROR] [SkillDetail] Uninstall failed for ${skillId}: ${errorMsg}`);
            this.postMessage({
                type: 'uninstallResult',
                skillId,
                toolName: this.currentToolName,
                toolDisplayName: this.currentToolDisplayName,
                success: false,
                error: errorMsg
            });
        }
    }
    async handleUpdate(skillId, skillName, githubUrl) {
        (0, UI_1.logToOutput)(`[SkillDetail] Updating skill ${skillId} (${skillName}) on ${this.currentToolName}`);
        try {
            // Get current installed skill
            const installed = (0, SkillsStorageService_1.getStorageService)().getInstalledSkill(this.currentToolName, skillId);
            if (!installed) {
                throw new Error('Skill not found in storage');
            }
            // Reinstall in the same scope. The new files replace the old ones only after the
            // download completes, so a failed update leaves the installed copy untouched.
            const isWorkspaceInstall = (vscode.workspace.workspaceFolders || [])
                .some((folder) => (0, SkillInstallPaths_1.isPathInside)(folder.uri.fsPath, installed.localPath));
            const installResult = isWorkspaceInstall
                ? await services_1.toolInstallService.installSkillToDirectory(this.currentToolName, skillId, skillName, githubUrl, path.dirname(installed.localPath))
                : await services_1.toolInstallService.installSkill(this.currentToolName, skillId, skillName, githubUrl);
            await (0, SkillsStorageService_1.getStorageService)().addInstalled(this.currentToolName, skillId, skillName, 'unknown', installResult.version, installResult);
            const localSkillMarkdown = await this.readLocalSkillMarkdown(installResult.installPath);
            const localRootDirectory = await this.listLocalDirectory(installResult.installPath, '');
            SkillsPanel_1.SkillsPanel.Current?.refreshInstalledSkills();
            (0, UI_1.logToOutput)(`[SkillDetail] Update completed for ${skillId} at ${installResult.installPath}`);
            this.postMessage({
                type: 'updateResult',
                skillId,
                toolName: this.currentToolName,
                toolDisplayName: this.currentToolDisplayName,
                success: true,
                localPath: installResult.installPath,
                localSkillMarkdown,
                localRootDirectory,
                error: null
            });
        }
        catch (error) {
            const errorMsg = error instanceof Error ? error.message : String(error);
            (0, UI_1.logToOutput)(`[ERROR] [SkillDetail] Update failed for ${skillId}: ${errorMsg}`);
            this.postMessage({
                type: 'updateResult',
                skillId,
                toolName: this.currentToolName,
                toolDisplayName: this.currentToolDisplayName,
                success: false,
                error: errorMsg
            });
        }
    }
    async handleOpenInstalledFolder(skillId, localPath) {
        (0, UI_1.logToOutput)(`[SkillDetail] Opening installed folder for ${skillId}`);
        try {
            const installed = (0, SkillsStorageService_1.getStorageService)().getInstalledSkill(this.currentToolName, skillId);
            const folderPath = installed?.localPath || localPath;
            if (!folderPath) {
                throw new Error('Installed skill folder was not found.');
            }
            await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(folderPath));
            (0, UI_1.logToOutput)(`[SkillDetail] Opened installed folder for ${skillId}: ${folderPath}`);
            this.postMessage({ type: 'openFolderResult', skillId, success: true, error: null });
        }
        catch (error) {
            const errorMsg = error instanceof Error ? error.message : String(error);
            (0, UI_1.logToOutput)(`[ERROR] [SkillDetail] Failed opening installed folder for ${skillId}: ${errorMsg}`);
            this.postMessage({ type: 'openFolderResult', skillId, success: false, error: errorMsg });
        }
    }
    async handleOpenSkillLocation(skillId) {
        try {
            const installed = (0, SkillsStorageService_1.getStorageService)().getInstalledSkill(this.currentToolName, skillId);
            if (!installed?.localPath) {
                throw new Error('Installed skill folder was not found.');
            }
            const locationPath = path.dirname(installed.localPath);
            await vscode.env.openExternal(vscode.Uri.file(locationPath));
            (0, UI_1.logToOutput)(`[SkillDetail] Opened skill location for ${skillId}: ${locationPath}`);
            this.postMessage({ type: 'openFolderResult', skillId, success: true, error: null });
        }
        catch (error) {
            const errorMsg = error instanceof Error ? error.message : String(error);
            (0, UI_1.logToOutput)(`[ERROR] [SkillDetail] Failed opening skill location for ${skillId}: ${errorMsg}`);
            this.postMessage({ type: 'openFolderResult', skillId, success: false, error: errorMsg });
        }
    }
    async createSkillDetailPayload(skill) {
        // The caller already has the skill (from search results or the local install), so no
        // marketplace lookup here: each one would use a unit of the shared daily search allowance.
        const fetchedSkill = skill;
        const installedSkill = (0, SkillsStorageService_1.getStorageService)().getInstalledSkill(this.currentToolName, skill.id);
        const localAuthor = installedSkill?.localPath
            ? this.readLocalSkillAuthor(installedSkill.localPath)
            : undefined;
        const detailSkill = {
            ...fetchedSkill,
            author: localAuthor || fetchedSkill.author || skill.author
        };
        // An installed skill opens from its local copy with no GitHub calls: the Repository tab loads
        // when first opened and the repository stats arrive in the background. A skill that is not
        // installed needs GitHub for its SKILL.md and files. Either way GitHub failures never stop
        // the panel from opening; they are reported in repoError.
        const hasLocalCopy = !!installedSkill?.localPath && fs.existsSync(installedSkill.localPath);
        const repo = hasLocalCopy
            ? this.localRepositoryPlaceholder(detailSkill, installedSkill?.sourceBranch, installedSkill?.sourcePath)
            : await this.loadRepositoryData(detailSkill);
        const resolvedContext = repo.context;
        const repoMetadata = repo.metadata;
        const initialDirectory = repo.initialDirectory;
        const initialPreview = repo.initialPreview;
        const rootDirectory = initialDirectory;
        const skillEmoji = (0, SkillEmoji_1.getSkillEmoji)(detailSkill.id);
        let localRootDirectory;
        let installDate;
        if (installedSkill?.localPath && fs.existsSync(installedSkill.localPath)) {
            try {
                localRootDirectory = await this.listLocalDirectory(installedSkill.localPath, '');
            }
            catch {
                localRootDirectory = undefined;
            }
            // Try to get install date from SKILL.md or skill.md
            const candidates = ['SKILL.md', 'skill.md'];
            for (const candidate of candidates) {
                const filePath = path.join(installedSkill.localPath, candidate);
                if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
                    try {
                        const stat = await fs.promises.stat(filePath);
                        installDate = (0, UI_1.formatDateTime)(stat.mtime);
                        break;
                    }
                    catch { }
                }
            }
        }
        let skillMarkdown;
        if (installedSkill?.localPath && fs.existsSync(installedSkill.localPath)) {
            skillMarkdown = await this.readLocalSkillMarkdown(installedSkill.localPath);
        }
        if (!skillMarkdown && repo.loaded && !repo.error) {
            try {
                const skillMarkdownPath = resolvedContext.skillPath
                    ? `${resolvedContext.skillPath}/SKILL.md`
                    : 'SKILL.md';
                const preview = await services_1.gitHubContentService.getFilePreview(resolvedContext, skillMarkdownPath);
                skillMarkdown = preview.content;
            }
            catch {
                // SKILL.md not found, that's okay
                skillMarkdown = undefined;
            }
        }
        return {
            skill: detailSkill,
            repoContext: resolvedContext,
            repoMetadata,
            rootDirectory,
            initialDirectory,
            initialPreview,
            localRootDirectory,
            localInitialDirectory: localRootDirectory,
            skillEmoji,
            skillMarkdown,
            installDate,
            repoError: repo.error,
            repoLoaded: repo.loaded
        };
    }
    /**
     * Repository context for an installed skill, built without any network call: from the GitHub URL
     * plus the branch and path recorded at install time. Nothing is loaded yet (loaded: false).
     */
    localRepositoryPlaceholder(skill, sourceBranch, sourcePath) {
        let context = { owner: '', repo: '', branch: '', skillPath: '', sourceUrl: skill.githubUrl || '' };
        try {
            if (skill.githubUrl) {
                context = services_1.gitHubContentService.parseGitHubUrl(skill.githubUrl);
            }
        }
        catch {
            // Invalid or non-GitHub URL: the Repository tab will report it when opened.
        }
        context = {
            ...context,
            branch: sourceBranch || context.branch,
            skillPath: sourcePath || context.skillPath
        };
        return {
            loaded: false,
            context,
            metadata: {
                fullName: context.owner ? `${context.owner}/${context.repo}` : '',
                description: '',
                defaultBranch: '',
                stargazersCount: 0,
                forksCount: 0,
                openIssuesCount: 0,
                updatedAt: '',
                htmlUrl: skill.githubUrl || ''
            },
            initialDirectory: { context, currentPath: context.skillPath || '', entries: [] }
        };
    }
    /**
     * Repository metadata and the first directory listing. Never throws: on failure it returns
     * placeholders built from the skill's GitHub URL plus the error message.
     */
    async loadRepositoryData(skill) {
        let context = {
            owner: '',
            repo: '',
            branch: '',
            skillPath: '',
            sourceUrl: skill.githubUrl || ''
        };
        let metadata = {
            fullName: '',
            description: '',
            defaultBranch: '',
            stargazersCount: 0,
            forksCount: 0,
            openIssuesCount: 0,
            updatedAt: '',
            htmlUrl: skill.githubUrl || ''
        };
        const emptyDirectory = () => ({ context, currentPath: context.skillPath || '', entries: [] });
        try {
            if (!skill.githubUrl) {
                throw new Error('This skill has no GitHub URL.');
            }
            context = services_1.gitHubContentService.parseGitHubUrl(skill.githubUrl);
            metadata = await services_1.gitHubContentService.getRepoMetadata(context);
            context = {
                ...context,
                branch: context.branch === 'HEAD' ? metadata.defaultBranch : context.branch
            };
            const initialPath = context.skillPath || '';
            if (!initialPath) {
                return { loaded: true, context, metadata, initialDirectory: await services_1.gitHubContentService.listDirectory(context, '') };
            }
            try {
                return { loaded: true, context, metadata, initialDirectory: await services_1.gitHubContentService.listDirectory(context, initialPath) };
            }
            catch (directoryError) {
                // The URL may point at a file rather than a folder: show its parent folder and preview the file.
                try {
                    const initialPreview = await services_1.gitHubContentService.getFilePreview(context, initialPath);
                    const parentPath = initialPath.includes('/') ? initialPath.slice(0, initialPath.lastIndexOf('/')) : '';
                    return { loaded: true, context, metadata, initialPreview, initialDirectory: await services_1.gitHubContentService.listDirectory(context, parentPath) };
                }
                catch {
                    throw directoryError;
                }
            }
        }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            const where = context.owner ? `${context.owner}/${context.repo}${context.skillPath ? `/${context.skillPath}` : ''}` : skill.githubUrl || skill.id;
            (0, UI_1.logToOutput)(`[SkillDetail] GitHub data unavailable for ${where}: ${message.replace(/\.$/, '')}. Showing local data only.`);
            return { loaded: true, context, metadata, initialDirectory: emptyDirectory(), error: message };
        }
    }
    readLocalSkillAuthor(localPath) {
        const metadataPath = path.join(localPath, 'skill.json');
        if (!fs.existsSync(metadataPath)) {
            return undefined;
        }
        try {
            const metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
            const author = typeof metadata.author === 'string' ? metadata.author.trim() : '';
            const owner = typeof metadata.owner === 'string' ? metadata.owner.trim() : '';
            return author || owner || undefined;
        }
        catch (error) {
            const errorMsg = error instanceof Error ? error.message : String(error);
            (0, UI_1.logToOutput)(`[SkillDetail] Failed reading local skill author from ${metadataPath}: ${errorMsg}`);
            return undefined;
        }
    }
    getInstalledSkillRoot(skillId) {
        const installed = (0, SkillsStorageService_1.getStorageService)().getInstalledSkill(this.currentToolName, skillId);
        if (!installed?.localPath) {
            throw new Error('This skill is not installed locally.');
        }
        if (!fs.existsSync(installed.localPath)) {
            throw new Error('Local skill folder does not exist.');
        }
        return installed.localPath;
    }
    getWorkspaceInstallDirectory() {
        const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
        if (!workspaceFolder) {
            throw new Error('No workspace folder is open for workspace installation.');
        }
        const agentLocation = (0, SkillLocationConfig_1.getSkillAgentLocation)(this.currentToolName);
        const workspaceInstallDir = agentLocation?.projectSkillDir || '.agents/skills';
        return path.join(workspaceFolder.uri.fsPath, workspaceInstallDir);
    }
    async readLocalSkillMarkdown(rootPath) {
        const candidates = ['SKILL.md', 'skill.md'];
        for (const candidate of candidates) {
            const filePath = path.join(rootPath, candidate);
            if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
                return fs.promises.readFile(filePath, 'utf8');
            }
        }
        return undefined;
    }
    async readRepositorySkillMarkdown(context) {
        const skillPath = (context.skillPath || '').replace(/^\/+|\/+$/g, '');
        const candidates = skillPath
            ? [`${skillPath}/SKILL.md`, `${skillPath}/skill.md`, skillPath]
            : ['SKILL.md', 'skill.md'];
        for (const candidate of candidates) {
            try {
                const preview = await services_1.gitHubContentService.getFilePreview(context, candidate);
                if (preview?.content) {
                    return preview.content;
                }
            }
            catch {
                // Continue searching other candidates.
            }
        }
        return undefined;
    }
    normalizeMarkdown(content) {
        return content.replace(/\r\n/g, '\n').trim();
    }
    async listLocalDirectory(rootPath, relativePath) {
        const safeRelativePath = this.normalizeRelativePath(relativePath);
        const absolutePath = this.resolveLocalPath(rootPath, safeRelativePath);
        const entries = await fs.promises.readdir(absolutePath, { withFileTypes: true });
        const mappedEntries = await Promise.all(entries.map(async (entry) => {
            const entryRelativePath = safeRelativePath
                ? `${safeRelativePath}/${entry.name}`
                : entry.name;
            const entryPath = path.join(absolutePath, entry.name);
            let isDirectory = entry.isDirectory();
            let size;
            if (entry.isSymbolicLink()) {
                try {
                    const targetStat = await fs.promises.stat(entryPath);
                    isDirectory = targetStat.isDirectory();
                    if (targetStat.isFile()) {
                        size = targetStat.size;
                    }
                }
                catch (error) {
                    const errorMsg = error instanceof Error ? error.message : String(error);
                    (0, UI_1.logToOutput)(`[SkillDetail] Failed reading symbolic link ${entryPath}: ${errorMsg}`);
                }
            }
            else if (entry.isFile()) {
                const stat = await fs.promises.stat(entryPath);
                size = stat.size;
            }
            if (isDirectory) {
                return {
                    name: entry.name,
                    path: entryRelativePath,
                    type: 'dir'
                };
            }
            return {
                name: entry.name,
                path: entryRelativePath,
                type: 'file',
                size
            };
        }));
        mappedEntries.sort((left, right) => {
            if (left.type !== right.type) {
                return left.type === 'dir' ? -1 : 1;
            }
            return left.name.localeCompare(right.name);
        });
        return {
            currentPath: safeRelativePath,
            entries: mappedEntries
        };
    }
    async getLocalFilePreview(rootPath, relativePath) {
        const safeRelativePath = this.normalizeRelativePath(relativePath);
        const absolutePath = this.resolveLocalPath(rootPath, safeRelativePath);
        const fileStat = await fs.promises.stat(absolutePath);
        if (!fileStat.isFile()) {
            throw new Error('Selected path is not a file.');
        }
        if (fileStat.size > SkillDetailPanel.MAX_LOCAL_PREVIEW_BYTES) {
            return {
                path: safeRelativePath,
                name: path.basename(safeRelativePath),
                languageHint: this.getLanguageHint(safeRelativePath),
                content: '',
                truncated: true,
                tooLarge: true,
                isBinary: false
            };
        }
        const buffer = await fs.promises.readFile(absolutePath);
        const isBinary = this.looksBinary(buffer);
        return {
            path: safeRelativePath,
            name: path.basename(safeRelativePath),
            languageHint: this.getLanguageHint(safeRelativePath),
            content: isBinary ? '' : buffer.toString('utf8'),
            truncated: false,
            tooLarge: false,
            isBinary
        };
    }
    normalizeRelativePath(value) {
        return value
            .replace(/\\/g, '/')
            .replace(/^\/+/, '')
            .replace(/\/+/g, '/');
    }
    resolveLocalPath(rootPath, relativePath) {
        const normalizedRoot = path.resolve(rootPath);
        const resolvedPath = path.resolve(normalizedRoot, relativePath || '.');
        const rootPrefix = normalizedRoot.endsWith(path.sep) ? normalizedRoot : `${normalizedRoot}${path.sep}`;
        if (resolvedPath !== normalizedRoot && !resolvedPath.startsWith(rootPrefix)) {
            throw new Error('Path is outside of the installed skill folder.');
        }
        return resolvedPath;
    }
    looksBinary(buffer) {
        const sample = buffer.subarray(0, 512);
        for (const byte of sample) {
            if (byte === 0) {
                return true;
            }
        }
        return false;
    }
    getLanguageHint(filePath) {
        const extension = filePath.includes('.') ? filePath.split('.').pop()?.toLowerCase() ?? '' : '';
        switch (extension) {
            case 'ts':
            case 'tsx':
                return 'typescript';
            case 'js':
            case 'jsx':
            case 'mjs':
            case 'cjs':
                return 'javascript';
            case 'json':
                return 'json';
            case 'md':
                return 'markdown';
            case 'yml':
            case 'yaml':
                return 'yaml';
            case 'py':
                return 'python';
            case 'sh':
                return 'shell';
            default:
                return 'text';
        }
    }
    postMessage(message) {
        this.panel.webview.postMessage(message);
    }
    getHtmlContent(detailPayload, isInstalled) {
        const webview = this.panel.webview;
        const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', 'extension', 'skilldetailpanel.css'));
        const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', 'extension', 'skilldetailpanel.js'));
        const assets = (0, WebviewAssets_1.getAssetUris)(webview, this.extensionUri);
        const nonce = (0, WebviewAssets_1.getNonce)();
        const installedSkill = (0, SkillsStorageService_1.getStorageService)().getInstalledSkill(this.currentToolName, detailPayload.skill.id);
        const initialState = (0, WebviewAssets_1.serializeForScript)({
            detail: detailPayload,
            isInstalled,
            installedLocalPath: installedSkill?.localPath || '',
            installedVersion: installedSkill?.version || '',
            installedLocalRootPath: installedSkill?.localPath ? path.dirname(installedSkill.localPath) : '',
            currentToolDisplayName: this.currentToolDisplayName,
            installDate: detailPayload.installDate || null,
            markdownItUri: assets.markdownItModule.toString()
        });
        return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="${(0, WebviewAssets_1.getCsp)(webview, nonce)}">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Skill: ${(0, WebviewAssets_1.escapeHtml)(detailPayload.skill.name)}</title>
  <link rel="stylesheet" href="${styleUri}">
  <script type="module" nonce="${nonce}" src="${assets.elementsScript}"></script>
</head>
<body>
  <div id="app" class="detail-root">
    <div id="loadingIndicator" class="loading hidden"><span class="spinner"></span> Loading...</div>
    <div id="errorMessage" class="error-message hidden"></div>
    <div id="detailContainer"></div>
  </div>
  <script nonce="${nonce}">window.__SKILL_DETAIL_INITIAL_STATE__ = ${initialState};</script>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
    }
}
exports.SkillDetailPanel = SkillDetailPanel;
//# sourceMappingURL=SkillDetailPanel.js.map