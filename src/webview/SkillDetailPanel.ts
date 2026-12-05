import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { getSkillAgentLocation } from '../common/SkillLocationConfig';
import { isPathInside } from '../common/SkillInstallPaths';
import { logToOutput, formatDateTime } from '../common/UI';
import { getSkillEmoji } from '../common/SkillEmoji';
import { gitHubContentService, toolInstallService } from '../services';
import { getStorageService } from '../services/SkillsStorageService';
import { SkillsPanel } from './SkillsPanel';
import { escapeHtml, getAssetUris, getCsp, getLocalResourceRoots, getNonce, serializeForScript } from './WebviewAssets';
import {
  GitHubDirectoryResult,
  GitHubFilePreview,
  GitHubRepoContext,
  GitHubRepoMetadata,
  LocalDirectoryResult,
  LocalFilePreview,
  LocalRepoEntry,
  Skill,
  SkillDetailPayload
} from '../services/types';

interface RepositoryData {
  /** False when nothing was fetched yet (installed skill opened from local data). */
  loaded: boolean;
  context: GitHubRepoContext;
  metadata: GitHubRepoMetadata;
  initialDirectory: GitHubDirectoryResult;
  initialPreview?: GitHubFilePreview;
  error?: string;
}

export class SkillDetailPanel {
  public static currentPanel: SkillDetailPanel | undefined;

  private readonly panel: vscode.WebviewPanel;
  private readonly extensionUri: vscode.Uri;
  private readonly currentToolName: string;
  private readonly currentToolDisplayName: string;
  private disposables: vscode.Disposable[] = [];
  private skill: Skill;
  private static readonly MAX_LOCAL_PREVIEW_BYTES = 100_000;

  private constructor(
    panel: vscode.WebviewPanel,
    extensionUri: vscode.Uri,
    skill: Skill,
    currentToolName: string,
    currentToolDisplayName: string
  ) {
    this.panel = panel;
    this.extensionUri = extensionUri;
    this.skill = skill;
    this.currentToolName = currentToolName;
    this.currentToolDisplayName = currentToolDisplayName;

    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);
    this.panel.webview.onDidReceiveMessage(
      (message) => this.handleWebviewMessage(message),
      null,
      this.disposables
    );
  }

  public static async createOrShow(
    extensionUri: vscode.Uri,
    skill: Skill,
    currentToolName: string,
    currentToolDisplayName: string
  ): Promise<void> {
    const column = vscode.ViewColumn.Active;

    if (SkillDetailPanel.currentPanel) {
      SkillDetailPanel.currentPanel.skill = skill;
      SkillDetailPanel.currentPanel.panel.title = `Skill: ${skill.name}`;
      SkillDetailPanel.currentPanel.panel.reveal(column);
      await SkillDetailPanel.currentPanel.render();
      return;
    }

    const panel = vscode.window.createWebviewPanel(
      'skillDetail',
      `Skill: ${skill.name}`,
      column,
      {
        enableScripts: true,
        enableForms: true,
        retainContextWhenHidden: true,
        localResourceRoots: getLocalResourceRoots(extensionUri)
      }
    );

    SkillDetailPanel.currentPanel = new SkillDetailPanel(
      panel,
      extensionUri,
      skill,
      currentToolName,
      currentToolDisplayName
    );
    await SkillDetailPanel.currentPanel.render();
    logToOutput(`[Webview] Skill detail opened: ${skill.name}`);
  }

  private dispose() {
    SkillDetailPanel.currentPanel = undefined;

    while (this.disposables.length > 0) {
      const disposable = this.disposables.pop();
      disposable?.dispose();
    }
  }

  private async render(): Promise<void> {
    const detailPayload = await this.createSkillDetailPayload(this.skill);
    const installedSkill = getStorageService().getInstalledSkill(this.currentToolName, this.skill.id);
    this.panel.webview.html = this.getHtmlContent(detailPayload, !!installedSkill);

    if (!detailPayload.repoLoaded) {
      void this.sendRepoMetadataInBackground(detailPayload.repoContext, detailPayload.skill.id);
    }
  }

  /**
   * Star, fork and issue counts for a panel that opened from local data. Fetched after the panel is
   * visible; a failure is only logged, since the Repository tab reports GitHub problems when opened.
   */
  private async sendRepoMetadataInBackground(context: GitHubRepoContext, skillId: string): Promise<void> {
    if (!context.owner || !context.repo) {
      return;
    }

    try {
      const metadata = await gitHubContentService.getRepoMetadata(context);
      if (this.skill.id === skillId) {
        this.postMessage({ type: 'repoMetadata', metadata });
      }
    } catch (error) {
      logToOutput(`[SkillDetail] Repository stats unavailable for ${context.owner}/${context.repo}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * First load of the Repository tab for a panel that opened from local data.
   */
  private async handleLoadRepository(): Promise<void> {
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

  private async handleWebviewMessage(message: any) {
    logToOutput(`[SkillDetail] Message received: ${message.type}`);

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
        logToOutput(`[SkillDetail] Unknown message type: ${message.type}`);
    }
  }

  private async handleCheckForUpdates(skillId: string, skillName: string, githubUrl: string) {
    logToOutput(`[SkillDetail] Checking for updates: ${skillId}`);
    try {
      const installed = getStorageService().getInstalledSkill(this.currentToolName, skillId);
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

      const repoContext = gitHubContentService.parseGitHubUrl(sourceUrl);
      const repoMetadata = await gitHubContentService.getRepoMetadata(repoContext);
      const resolvedContext: GitHubRepoContext = {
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

      const updateChoice = await vscode.window.showInformationMessage(
        `${skillName || skillId} has a newer SKILL.md in the repository. Do you want to update now?`,
        'Update',
        'Later'
      );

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
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      logToOutput(`[ERROR] [SkillDetail] Check for updates failed for ${skillId}: ${errorMsg}`);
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

  private async handleLoadRepoPath(context: GitHubRepoContext, path: string) {
    logToOutput(`[SkillDetail] Loading repository path: ${path || '/'} for ${context.owner}/${context.repo}`);
    try {
      const directory = await gitHubContentService.listDirectory(context, path);
      logToOutput(`[SkillDetail] Loaded repository path: ${path || '/'} (${directory.entries.length} entries)`);
      this.postMessage({ type: 'repoDirectory', directory, error: null });
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      logToOutput(`[ERROR] [SkillDetail] Failed loading repository path ${path || '/'}: ${errorMsg}`);
      this.postMessage({ type: 'repoDirectory', directory: null, error: errorMsg });
    }
  }

  private async handleOpenRepoFile(context: GitHubRepoContext, path: string) {
    logToOutput(`[SkillDetail] Opening repository file: ${path || '(unknown)'}`);
    try {
      const preview = await gitHubContentService.getFilePreview(context, path);
      logToOutput(`[SkillDetail] Opened repository file: ${preview.path}`);
      this.postMessage({ type: 'filePreview', preview, error: null });
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      logToOutput(`[ERROR] [SkillDetail] Failed opening repository file ${path || '(unknown)'}: ${errorMsg}`);
      this.postMessage({ type: 'filePreview', preview: null, error: errorMsg });
    }
  }

  private async handleLoadLocalPath(skillId: string, localPath: string) {
    logToOutput(`[SkillDetail] Loading local path: ${localPath || '/'} for ${skillId}`);
    try {
      const rootPath = this.getInstalledSkillRoot(skillId);
      const directory = await this.listLocalDirectory(rootPath, localPath || '');
      logToOutput(`[SkillDetail] Loaded local path: ${localPath || '/'} (${directory.entries.length} entries)`);
      this.postMessage({ type: 'localDirectory', directory, error: null });
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      logToOutput(`[ERROR] [SkillDetail] Failed loading local path ${localPath || '/'} for ${skillId}: ${errorMsg}`);
      this.postMessage({ type: 'localDirectory', directory: null, error: errorMsg });
    }
  }

  private async handleOpenLocalFile(skillId: string, localPath: string) {
    logToOutput(`[SkillDetail] Opening local file: ${localPath || '(unknown)'} for ${skillId}`);
    try {
      const rootPath = this.getInstalledSkillRoot(skillId);
      const preview = await this.getLocalFilePreview(rootPath, localPath || '');
      logToOutput(`[SkillDetail] Opened local file: ${preview.path}`);
      this.postMessage({ type: 'localFilePreview', preview, error: null });
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      logToOutput(`[ERROR] [SkillDetail] Failed opening local file ${localPath || '(unknown)'} for ${skillId}: ${errorMsg}`);
      this.postMessage({ type: 'localFilePreview', preview: null, error: errorMsg });
    }
  }

  private async handleOpenExternal(url: string) {
    if (!url) {
      return;
    }

    try {
      logToOutput(`[SkillDetail] Opening external URL: ${url}`);
      await vscode.env.openExternal(vscode.Uri.parse(url));
      logToOutput(`[SkillDetail] Opened external URL: ${url}`);
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      logToOutput(`[ERROR] [SkillDetail] Failed opening external URL ${url}: ${errorMsg}`);
      this.postMessage({ type: 'externalOpenResult', success: false, error: errorMsg });
    }
  }

  private async handleInstall(skillId: string, skillName: string, githubUrl: string) {
    logToOutput(`[SkillDetail] Installing skill ${skillId} (${skillName}) to ${this.currentToolName}`);
    try {
      const installResult = await toolInstallService.installSkill(this.currentToolName, skillId, skillName, githubUrl);
      await getStorageService().addInstalled(this.currentToolName, skillId, skillName, 'unknown', installResult.version, installResult);

      const localSkillMarkdown = await this.readLocalSkillMarkdown(installResult.installPath);
      const localRootDirectory = await this.listLocalDirectory(installResult.installPath, '');

      SkillsPanel.Current?.refreshInstalledSkills();
      logToOutput(`[SkillDetail] Install completed for ${skillId} at ${installResult.installPath}`);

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
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      logToOutput(`[ERROR] [SkillDetail] Install failed for ${skillId}: ${errorMsg}`);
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

  private async handleInstallWorkspace(skillId: string, skillName: string, githubUrl: string) {
    logToOutput(`[SkillDetail] Installing skill ${skillId} (${skillName}) to workspace`);
    try {
      const workspaceInstallDir = this.getWorkspaceInstallDirectory();
      const installResult = await toolInstallService.installSkillToDirectory(
        this.currentToolName,
        skillId,
        skillName,
        githubUrl,
        workspaceInstallDir
      );

      await getStorageService().addInstalled(this.currentToolName, skillId, skillName, 'unknown', installResult.version, installResult);

      const localSkillMarkdown = await this.readLocalSkillMarkdown(installResult.installPath);
      const localRootDirectory = await this.listLocalDirectory(installResult.installPath, '');

      SkillsPanel.Current?.refreshInstalledSkills();
      logToOutput(`[SkillDetail] Workspace install completed for ${skillId} at ${installResult.installPath}`);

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
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      logToOutput(`[ERROR] [SkillDetail] Workspace install failed for ${skillId}: ${errorMsg}`);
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

  private async handleUninstall(skillId: string) {
    logToOutput(`[SkillDetail] Uninstalling skill ${skillId} from ${this.currentToolName}`);
    try {
      const installed = getStorageService().getInstalledSkill(this.currentToolName, skillId);
      if (!installed) {
        throw new Error('Skill not found in storage');
      }

      await toolInstallService.uninstallSkill(this.currentToolName, skillId, installed.localPath);
      await getStorageService().removeInstalled(this.currentToolName, skillId);
      SkillsPanel.Current?.refreshInstalledSkills();
      logToOutput(`[SkillDetail] Uninstall completed for ${skillId}`);
      this.postMessage({
        type: 'uninstallResult',
        skillId,
        toolName: this.currentToolName,
        toolDisplayName: this.currentToolDisplayName,
        success: true,
        error: null
      });
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      logToOutput(`[ERROR] [SkillDetail] Uninstall failed for ${skillId}: ${errorMsg}`);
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

  private async handleUpdate(skillId: string, skillName: string, githubUrl: string) {
    logToOutput(`[SkillDetail] Updating skill ${skillId} (${skillName}) on ${this.currentToolName}`);
    try {
      // Get current installed skill
      const installed = getStorageService().getInstalledSkill(this.currentToolName, skillId);
      if (!installed) {
        throw new Error('Skill not found in storage');
      }

      // Reinstall in the same scope. The new files replace the old ones only after the
      // download completes, so a failed update leaves the installed copy untouched.
      const isWorkspaceInstall = (vscode.workspace.workspaceFolders || [])
        .some((folder) => isPathInside(folder.uri.fsPath, installed.localPath));
      const installResult = isWorkspaceInstall
        ? await toolInstallService.installSkillToDirectory(
          this.currentToolName,
          skillId,
          skillName,
          githubUrl,
          path.dirname(installed.localPath)
        )
        : await toolInstallService.installSkill(this.currentToolName, skillId, skillName, githubUrl);
      await getStorageService().addInstalled(this.currentToolName, skillId, skillName, 'unknown', installResult.version, installResult);

      const localSkillMarkdown = await this.readLocalSkillMarkdown(installResult.installPath);
      const localRootDirectory = await this.listLocalDirectory(installResult.installPath, '');

      SkillsPanel.Current?.refreshInstalledSkills();
      logToOutput(`[SkillDetail] Update completed for ${skillId} at ${installResult.installPath}`);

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
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      logToOutput(`[ERROR] [SkillDetail] Update failed for ${skillId}: ${errorMsg}`);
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

  private async handleOpenInstalledFolder(skillId: string, localPath: string) {
    logToOutput(`[SkillDetail] Opening installed folder for ${skillId}`);
    try {
      const installed = getStorageService().getInstalledSkill(this.currentToolName, skillId);
      const folderPath = installed?.localPath || localPath;

      if (!folderPath) {
        throw new Error('Installed skill folder was not found.');
      }

      await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(folderPath));
      logToOutput(`[SkillDetail] Opened installed folder for ${skillId}: ${folderPath}`);
      this.postMessage({ type: 'openFolderResult', skillId, success: true, error: null });
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      logToOutput(`[ERROR] [SkillDetail] Failed opening installed folder for ${skillId}: ${errorMsg}`);
      this.postMessage({ type: 'openFolderResult', skillId, success: false, error: errorMsg });
    }
  }

  private async handleOpenSkillLocation(skillId: string): Promise<void> {
    try {
      const installed = getStorageService().getInstalledSkill(this.currentToolName, skillId);
      if (!installed?.localPath) {
        throw new Error('Installed skill folder was not found.');
      }

      const locationPath = path.dirname(installed.localPath);
      await vscode.env.openExternal(vscode.Uri.file(locationPath));
      logToOutput(`[SkillDetail] Opened skill location for ${skillId}: ${locationPath}`);
      this.postMessage({ type: 'openFolderResult', skillId, success: true, error: null });
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      logToOutput(`[ERROR] [SkillDetail] Failed opening skill location for ${skillId}: ${errorMsg}`);
      this.postMessage({ type: 'openFolderResult', skillId, success: false, error: errorMsg });
    }
  }

  private async createSkillDetailPayload(skill: Skill): Promise<SkillDetailPayload & { installDate?: string }> {
    // The caller already has the skill (from search results or the local install), so no
    // marketplace lookup here: each one would use a unit of the shared daily search allowance.
    const fetchedSkill = skill;
    const installedSkill = getStorageService().getInstalledSkill(this.currentToolName, skill.id);
    const localAuthor = installedSkill?.localPath
      ? this.readLocalSkillAuthor(installedSkill.localPath)
      : undefined;
    const detailSkill: Skill = {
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
    const skillEmoji = getSkillEmoji(detailSkill.id);

    let localRootDirectory: LocalDirectoryResult | undefined;
    let installDate: string | undefined;
    if (installedSkill?.localPath && fs.existsSync(installedSkill.localPath)) {
      try {
        localRootDirectory = await this.listLocalDirectory(installedSkill.localPath, '');
      } catch {
        localRootDirectory = undefined;
      }
      // Try to get install date from SKILL.md or skill.md
      const candidates = ['SKILL.md', 'skill.md'];
      for (const candidate of candidates) {
        const filePath = path.join(installedSkill.localPath, candidate);
        if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
          try {
            const stat = await fs.promises.stat(filePath);
            installDate = formatDateTime(stat.mtime);
            break;
          } catch {}
        }
      }
    }

    let skillMarkdown: string | undefined;
    if (installedSkill?.localPath && fs.existsSync(installedSkill.localPath)) {
      skillMarkdown = await this.readLocalSkillMarkdown(installedSkill.localPath);
    }

    if (!skillMarkdown && repo.loaded && !repo.error) {
      try {
        const skillMarkdownPath = resolvedContext.skillPath
          ? `${resolvedContext.skillPath}/SKILL.md`
          : 'SKILL.md';
        const preview = await gitHubContentService.getFilePreview(resolvedContext, skillMarkdownPath);
        skillMarkdown = preview.content;
      } catch {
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
  private localRepositoryPlaceholder(skill: Skill, sourceBranch?: string, sourcePath?: string): RepositoryData {
    let context: GitHubRepoContext = { owner: '', repo: '', branch: '', skillPath: '', sourceUrl: skill.githubUrl || '' };
    try {
      if (skill.githubUrl) {
        context = gitHubContentService.parseGitHubUrl(skill.githubUrl);
      }
    } catch {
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
  private async loadRepositoryData(skill: Skill): Promise<RepositoryData> {
    let context: GitHubRepoContext = {
      owner: '',
      repo: '',
      branch: '',
      skillPath: '',
      sourceUrl: skill.githubUrl || ''
    };
    let metadata: GitHubRepoMetadata = {
      fullName: '',
      description: '',
      defaultBranch: '',
      stargazersCount: 0,
      forksCount: 0,
      openIssuesCount: 0,
      updatedAt: '',
      htmlUrl: skill.githubUrl || ''
    };
    const emptyDirectory = (): GitHubDirectoryResult => ({ context, currentPath: context.skillPath || '', entries: [] });

    try {
      if (!skill.githubUrl) {
        throw new Error('This skill has no GitHub URL.');
      }

      context = gitHubContentService.parseGitHubUrl(skill.githubUrl);
      metadata = await gitHubContentService.getRepoMetadata(context);
      context = {
        ...context,
        branch: context.branch === 'HEAD' ? metadata.defaultBranch : context.branch
      };

      const initialPath = context.skillPath || '';
      if (!initialPath) {
        return { loaded: true, context, metadata, initialDirectory: await gitHubContentService.listDirectory(context, '') };
      }

      try {
        return { loaded: true, context, metadata, initialDirectory: await gitHubContentService.listDirectory(context, initialPath) };
      } catch (directoryError) {
        // The URL may point at a file rather than a folder: show its parent folder and preview the file.
        try {
          const initialPreview = await gitHubContentService.getFilePreview(context, initialPath);
          const parentPath = initialPath.includes('/') ? initialPath.slice(0, initialPath.lastIndexOf('/')) : '';
          return { loaded: true, context, metadata, initialPreview, initialDirectory: await gitHubContentService.listDirectory(context, parentPath) };
        } catch {
          throw directoryError;
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const where = context.owner ? `${context.owner}/${context.repo}${context.skillPath ? `/${context.skillPath}` : ''}` : skill.githubUrl || skill.id;
      logToOutput(`[SkillDetail] GitHub data unavailable for ${where}: ${message.replace(/\.$/, '')}. Showing local data only.`);
      return { loaded: true, context, metadata, initialDirectory: emptyDirectory(), error: message };
    }
  }

  private readLocalSkillAuthor(localPath: string): string | undefined {
    const metadataPath = path.join(localPath, 'skill.json');
    if (!fs.existsSync(metadataPath)) {
      return undefined;
    }

    try {
      const metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8')) as {
        author?: unknown;
        owner?: unknown;
      };
      const author = typeof metadata.author === 'string' ? metadata.author.trim() : '';
      const owner = typeof metadata.owner === 'string' ? metadata.owner.trim() : '';
      return author || owner || undefined;
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      logToOutput(`[SkillDetail] Failed reading local skill author from ${metadataPath}: ${errorMsg}`);
      return undefined;
    }
  }

  private getInstalledSkillRoot(skillId: string): string {
    const installed = getStorageService().getInstalledSkill(this.currentToolName, skillId);
    if (!installed?.localPath) {
      throw new Error('This skill is not installed locally.');
    }

    if (!fs.existsSync(installed.localPath)) {
      throw new Error('Local skill folder does not exist.');
    }

    return installed.localPath;
  }

  private getWorkspaceInstallDirectory(): string {
    const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
    if (!workspaceFolder) {
      throw new Error('No workspace folder is open for workspace installation.');
    }

    const agentLocation = getSkillAgentLocation(this.currentToolName);
    const workspaceInstallDir = agentLocation?.projectSkillDir || '.agents/skills';

    return path.join(workspaceFolder.uri.fsPath, workspaceInstallDir);
  }

  private async readLocalSkillMarkdown(rootPath: string): Promise<string | undefined> {
    const candidates = ['SKILL.md', 'skill.md'];
    for (const candidate of candidates) {
      const filePath = path.join(rootPath, candidate);
      if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        return fs.promises.readFile(filePath, 'utf8');
      }
    }

    return undefined;
  }

  private async readRepositorySkillMarkdown(context: GitHubRepoContext): Promise<string | undefined> {
    const skillPath = (context.skillPath || '').replace(/^\/+|\/+$/g, '');
    const candidates = skillPath
      ? [`${skillPath}/SKILL.md`, `${skillPath}/skill.md`, skillPath]
      : ['SKILL.md', 'skill.md'];

    for (const candidate of candidates) {
      try {
        const preview = await gitHubContentService.getFilePreview(context, candidate);
        if (preview?.content) {
          return preview.content;
        }
      } catch {
        // Continue searching other candidates.
      }
    }

    return undefined;
  }

  private normalizeMarkdown(content: string): string {
    return content.replace(/\r\n/g, '\n').trim();
  }

  private async listLocalDirectory(rootPath: string, relativePath: string): Promise<LocalDirectoryResult> {
    const safeRelativePath = this.normalizeRelativePath(relativePath);
    const absolutePath = this.resolveLocalPath(rootPath, safeRelativePath);
    const entries = await fs.promises.readdir(absolutePath, { withFileTypes: true });

    const mappedEntries: LocalRepoEntry[] = await Promise.all(entries.map(async (entry) => {
      const entryRelativePath = safeRelativePath
        ? `${safeRelativePath}/${entry.name}`
        : entry.name;
      const entryPath = path.join(absolutePath, entry.name);
      let isDirectory = entry.isDirectory();
      let size: number | undefined;

      if (entry.isSymbolicLink()) {
        try {
          const targetStat = await fs.promises.stat(entryPath);
          isDirectory = targetStat.isDirectory();
          if (targetStat.isFile()) {
            size = targetStat.size;
          }
        } catch (error) {
          const errorMsg = error instanceof Error ? error.message : String(error);
          logToOutput(`[SkillDetail] Failed reading symbolic link ${entryPath}: ${errorMsg}`);
        }
      } else if (entry.isFile()) {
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

  private async getLocalFilePreview(rootPath: string, relativePath: string): Promise<LocalFilePreview> {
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

  private normalizeRelativePath(value: string): string {
    return value
      .replace(/\\/g, '/')
      .replace(/^\/+/, '')
      .replace(/\/+/g, '/');
  }

  private resolveLocalPath(rootPath: string, relativePath: string): string {
    const normalizedRoot = path.resolve(rootPath);
    const resolvedPath = path.resolve(normalizedRoot, relativePath || '.');
    const rootPrefix = normalizedRoot.endsWith(path.sep) ? normalizedRoot : `${normalizedRoot}${path.sep}`;

    if (resolvedPath !== normalizedRoot && !resolvedPath.startsWith(rootPrefix)) {
      throw new Error('Path is outside of the installed skill folder.');
    }

    return resolvedPath;
  }

  private looksBinary(buffer: Buffer): boolean {
    const sample = buffer.subarray(0, 512);
    for (const byte of sample) {
      if (byte === 0) {
        return true;
      }
    }

    return false;
  }

  private getLanguageHint(filePath: string): string {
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

  private postMessage(message: any) {
    this.panel.webview.postMessage(message);
  }

  private getHtmlContent(detailPayload: SkillDetailPayload & { installDate?: string }, isInstalled: boolean): string {
    const webview = this.panel.webview;
    const styleUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'media', 'extension', 'skilldetailpanel.css')
    );
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'media', 'extension', 'skilldetailpanel.js')
    );
    const assets = getAssetUris(webview, this.extensionUri);
    const nonce = getNonce();
    const installedSkill = getStorageService().getInstalledSkill(this.currentToolName, detailPayload.skill.id);
    const initialState = serializeForScript({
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
  <meta http-equiv="Content-Security-Policy" content="${getCsp(webview, nonce)}">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Skill: ${escapeHtml(detailPayload.skill.name)}</title>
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