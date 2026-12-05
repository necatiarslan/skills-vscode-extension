# v1.0.0
    -initial release

# v1.0.1
    -fix: update readme file

# v1.0.2
    - icon update

# v1.0.3
    - panel changes, fix bugs

# v1.0.4
    - Check For Updates: per skill, for all managed skills, and once a day on startup
    - Mark outdated skills and update them in place
    - Refresh Skills Index command
    - Open a skill's install location and its source on GitHub from the detail panel
    - Better author and metadata handling for installed skills

# v1.0.5
    Security
    - Fix script injection in the skill detail panels: a SKILL.md could break out of the page state and run code
    - Load webview libraries from the extension instead of CDNs, under a strict Content Security Policy
    - Keep skill ids and downloaded file paths inside the skill folder
    - Accept only github.com skill URLs over HTTPS

    Installs and updates
    - Install and update atomically: a failed download never removes the installed copy
    - Fix workspace installs for Claude Code and Windsurf
    - Uninstalled skills no longer come back after Refresh Skills Index (Claude Code, Windsurf)
    - Update keeps workspace skills in the workspace
    - Record the installed GitHub commit and show it as the skill's version
    - Skip broken skill.json files instead of failing the whole list

    Detail panel
    - Installed skills open from the local copy with no network calls; the Repository tab loads on first open and repository stats load in the background
    - The panel opens even when GitHub is unreachable or the skill was moved or deleted upstream, and explains what is missing
    - Stop calling the marketplace's nonexistent skill-detail endpoint; look skills up by name and owner, at most once

    GitHub and network
    - New "Sign in to GitHub" command: 5,000 requests/hour instead of 60
    - 30-second timeout and redirect support for all requests
    - Log every request (status, time, size, remaining quota) to the AI-Skills-Log output channel, with tokens redacted

    Other
    - Fix panels not loading on Linux, WSL and remote hosts (file name case)
    - Smaller package: no build leftovers or development files
    - Lint works again with TypeScript 7; added unit tests (npm test)
    - README rewritten to match current behavior
