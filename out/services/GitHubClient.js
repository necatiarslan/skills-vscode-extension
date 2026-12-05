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
exports.registerGitHubAuthListener = registerGitHubAuthListener;
exports.signInToGitHub = signInToGitHub;
exports.githubGetJson = githubGetJson;
exports.githubGetRaw = githubGetRaw;
const vscode = __importStar(require("vscode"));
const UI_1 = require("../common/UI");
const HttpLogFormat_1 = require("../common/HttpLogFormat");
const HttpClient_1 = require("./HttpClient");
const GITHUB_API_BASE = 'https://api.github.com';
const GITHUB_SCOPES = ['read:user'];
const TOKEN_HOSTS = ['api.github.com', 'raw.githubusercontent.com'];
let cachedToken;
let tokenResolved = false;
/**
 * Clears the cached GitHub session whenever the user signs in or out.
 */
function registerGitHubAuthListener(context) {
    context.subscriptions.push(vscode.authentication.onDidChangeSessions((event) => {
        if (event.provider.id === 'github') {
            (0, UI_1.logToOutput)('[GitHub] GitHub sign-in changed; session will be re-read on the next request');
            cachedToken = undefined;
            tokenResolved = false;
        }
    }));
}
/**
 * Prompts the user to sign in to GitHub. Signed-in requests get 5,000 requests per hour instead of 60.
 */
async function signInToGitHub() {
    try {
        const session = await vscode.authentication.getSession('github', GITHUB_SCOPES, { createIfNone: true });
        cachedToken = session.accessToken;
        tokenResolved = true;
        (0, UI_1.logToOutput)(`[GitHub] Signed in as ${session.account.label}`);
        return true;
    }
    catch (error) {
        (0, UI_1.logToOutput)(`[GitHub] Sign-in cancelled or failed: ${error instanceof Error ? error.message : String(error)}`);
        return false;
    }
}
async function getToken() {
    if (tokenResolved) {
        return cachedToken;
    }
    try {
        // silent: reuse an existing session only, never prompt.
        const session = await vscode.authentication.getSession('github', GITHUB_SCOPES, { silent: true });
        cachedToken = session?.accessToken;
        (0, UI_1.logToOutput)(session
            ? `[GitHub] Using signed-in GitHub session (${session.account.label}): 5,000 requests/hour`
            : '[GitHub] No GitHub session: anonymous requests, 60/hour per IP');
    }
    catch (error) {
        cachedToken = undefined;
        (0, UI_1.logToOutput)(`[GitHub] Could not read GitHub session, continuing anonymously: ${error instanceof Error ? error.message : String(error)}`);
    }
    tokenResolved = true;
    return cachedToken;
}
function describeFailure(response, url) {
    const remaining = response.headers['x-ratelimit-remaining'];
    if ((response.statusCode === 403 || response.statusCode === 429) && remaining === '0') {
        const hint = cachedToken
            ? 'Try again later.'
            : 'Run "AI Agent Skills: Sign in to GitHub" to raise the limit, or try again later.';
        return new Error(`GitHub API rate limit reached. ${hint}`);
    }
    if (response.statusCode === 404) {
        return new Error('GitHub repository or path not found.');
    }
    return new Error(`GitHub request failed (${response.statusCode}): ${(0, HttpLogFormat_1.redactUrl)(url)}`);
}
async function githubGet(url, accept) {
    const token = await getToken();
    const response = await (0, HttpClient_1.httpGet)(url, {
        headers: { Accept: accept, 'X-GitHub-Api-Version': '2022-11-28' },
        sensitiveHeaders: token ? { Authorization: `Bearer ${token}` } : undefined,
        sensitiveHosts: TOKEN_HOSTS,
        label: 'GitHub'
    });
    if (response.statusCode < 200 || response.statusCode >= 300) {
        const failure = describeFailure(response, url);
        (0, UI_1.logToOutput)(`[GitHub] ${failure.message}`);
        throw failure;
    }
    const remaining = Number(response.headers['x-ratelimit-remaining']);
    if (Number.isFinite(remaining) && remaining > 0 && remaining <= 10) {
        (0, UI_1.logToOutput)(`[GitHub] Warning: only ${remaining} GitHub API requests left this hour${cachedToken ? '' : '. Sign in to GitHub to raise the limit.'}`);
    }
    return response;
}
/**
 * GET a GitHub API path (e.g. "/repos/owner/repo") or absolute GitHub URL and parse JSON.
 */
async function githubGetJson(pathOrUrl) {
    const url = pathOrUrl.startsWith('https://') ? pathOrUrl : `${GITHUB_API_BASE}${pathOrUrl}`;
    const response = await githubGet(url, 'application/vnd.github+json');
    return JSON.parse(response.body.toString('utf8'));
}
/**
 * Download raw file bytes from a GitHub download URL.
 */
async function githubGetRaw(url) {
    const response = await githubGet(url, 'application/vnd.github.raw');
    return response.body;
}
//# sourceMappingURL=GitHubClient.js.map