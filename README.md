# AI Agent Skills

![AI Agent Skills](media/readme/main.png)

A Visual Studio Code extension to discover, inspect, install, update, and manage AI Agent Skills from the [Skills Marketplace](https://skillsmp.com/), right from the sidebar.

Works in Visual Studio Code and VS Code-based editors, including Cursor, Windsurf, and Antigravity. Skills are installed where the editor's AI agent reads them, and where other agents (Claude Code, Codex, Gemini CLI, OpenCode) can share them.

## 🔑 Features

- **Marketplace search**: find skills on [skillsmp.com](https://skillsmp.com/) and see recommendations for your editor
- **Skill details**: read a skill's `SKILL.md`, its metadata, and its files before or after installing
- **Install anywhere**: globally for your user, or into the current workspace for a team or project
- **Updates**: check installed skills against GitHub and update them in place
- **See everything installed**: skills installed by this extension and skills added by hand or by other tools
- **Works offline for installed skills**: details open from the local copy, even if GitHub is unreachable

## 📂 Sidebar

The AI Agent Skills view has four sections:

- **Search**: search the marketplace
- **Global**: skills installed for your user account
- **Workspace**: skills installed inside the open workspace
- **Recommended**: popular marketplace skills for your editor

Global and Workspace list both managed and unmanaged skills (see [Managed vs Unmanaged](#-managed-vs-unmanaged-skills)).

![Sidebar layout](media/readme/side-panel.png)

## 🔎 Search

Type in the search box to search the marketplace by keyword.

Three keywords filter your installed skills instead of searching the marketplace:

| Keyword | Shows |
|---|---|
| `managed` | Skills installed by this extension |
| `unmanaged` | Skills added by hand or by other tools |
| `outdated` | Installed skills with an update available |

![Marketplace search](media/readme/skill-search.png)

## 🧩 Skill Detail Panel

Click a skill to open its detail panel:

- **Skill**: the rendered `SKILL.md`
- **Details**: identifier, installation (tool, path, date), GitHub source (repository, path, branch), and marketplace and repository stats
- **Files**: the installed copy's files, with a text preview (installed skills only)
- **Repository**: the skill's files on GitHub, with a text preview

From the panel you can **Install**, install to the **Workspace**, **Uninstall**, **Check For Updates**, and **Update**.

Installed skills open from their local copy without contacting GitHub. The Repository tab loads from GitHub when you open it. Repository stats (stars, forks, issues) fill in after the panel appears. If GitHub can't be reached, or the skill was moved or deleted upstream, the panel still opens, shows what it has locally, and explains what's missing.

## ⚙️ Installing Skills

### Global installation

Available in every workspace. The files are downloaded once into the shared folder `~/.agents/skills/<skill>`.

| Agent | Reads skills from | How the skill gets there |
|---|---|---|
| VS Code (GitHub Copilot), Cursor, Antigravity, Codex, Gemini CLI, OpenCode | `~/.agents/skills` | Directly: the shared folder |
| Claude Code | `~/.claude/skills` | Linked to the shared folder |
| Windsurf | `~/.codeium/windsurf/skills` | Linked to the shared folder |

Links are symbolic links (junctions on Windows). Where a link can't be created, the files are copied instead.

### Workspace installation

Available only in that workspace, and easy to commit for your team. Files are downloaded straight into the agent's project folder, with no links:

| Agent | Workspace folder |
|---|---|
| Claude Code | `.claude/skills/<skill>` |
| Windsurf | `.windsurf/skills/<skill>` |
| All others | `.agents/skills/<skill>` |

### Safe installs and updates

New files are downloaded into a temporary folder first and only replace the installed copy once the download completes. If a download fails (network, rate limit, the skill was removed upstream), your existing copy is left untouched.

Each managed skill folder contains a `skill.json` recording where it came from (repository, branch, path) and the GitHub commit it was installed from. That commit is shown as the skill's version.

### Uninstalling

Uninstall removes the skill folder. For Claude Code and Windsurf global installs, it removes both the link and the shared copy in `~/.agents/skills`, unless another agent still links to it. Agents that read `~/.agents/skills` directly lose the skill too.

## 🔄 Updates

- **Check For Updates** (view toolbar menu, or a skill's detail panel) compares each managed skill's `SKILL.md` with the one on GitHub and marks changed skills as outdated.
- The check also runs quietly once a day when the extension starts.
- **Update** reinstalls the skill in the same place (global or workspace).

## 🔍 Managed vs Unmanaged Skills

### Managed skills

- Installed by this extension (they have a `skill.json`)
- Show their GitHub source, version, and install details
- Can be updated and uninstalled from the extension

![Managed skill](media/readme/managed-skill.png)

### Unmanaged skills

- Skill folders without a `skill.json`: written by hand, copied in, or installed by other tools
- Found in the same global and workspace skill folders
- Shown with muted styling; can be viewed and uninstalled

![Unmanaged skill](media/readme/unmanaged-skill.png)

## 🧰 Commands

Available from the AI Agent Skills view's toolbar and `...` menu:

| Command | What it does |
|---|---|
| Refresh | Reload the installed skills lists |
| Refresh Skills Index | Rescan the global skill folders and rebuild the list of managed skills |
| Check For Updates | Check all managed skills for updates |
| Sign in to GitHub | Use your GitHub account for downloads (see below) |
| Bug and New Feature Request | Open the issue tracker |
| Donate | Open GitHub Sponsors |

## 🌐 Network Access and Limits

The extension contacts two services:

- **Skills Marketplace** (`skillsmp.com`): search and recommendations. Searches count against a daily allowance; opening an installed skill uses none.
- **GitHub** (`api.github.com`, `raw.githubusercontent.com`): skill files, repository stats, and update checks.

GitHub allows 60 requests per hour without signing in, and installing one skill takes several. Run **Sign in to GitHub** to use your account's limit of 5,000 per hour instead. The extension only reads public data, asks for the minimal `read:user` scope, and sends the token only to GitHub. If you're already signed in to GitHub in VS Code, it uses that session automatically, without asking.

## 🪵 Logs

Open **View → Output** and choose **AI-Skills-Log** to see what the extension is doing. Every network request is logged with its status, time, size, and remaining quota, for example:

```
[HTTP #3] [GitHub] → GET https://api.github.com/repos/anthropics/skills (no auth)
[HTTP #3] [GitHub] ← 200 OK in 311ms, 6.3 KB, rate limit 51/60 left
```

Tokens and secret-looking URL parameters are never written to the log.

## 🛠️ Development

Requires Node.js and VS Code 1.106 or later.

```bash
npm install
```

```bash
npm test
```

`npm test` runs lint, compiles, and runs the unit tests. Press F5 in VS Code to start an Extension Development Host. TypeScript 7 compiles the extension; TypeScript 6 is installed alongside it only because typescript-eslint doesn't support TypeScript 7 yet.

## 💖 Sponsor & Feedback

- **Report issues or request features**: [GitHub Issues](https://github.com/necatiarslan/skills-vscode-extension/issues)
- **Support the project**: [GitHub Sponsors](https://github.com/sponsors/necatiarslan)

## 🚀 Roadmap

- Workspace-aware recommendations
- Usage video

## 📬 Stay in Touch

- Author: Necati ARSLAN (necatia@gmail.com)
- LinkedIn: https://www.linkedin.com/in/necati-arslan/

Enjoy! 🚀
