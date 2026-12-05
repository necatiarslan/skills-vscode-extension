import * as vscode from 'vscode';
import { logToOutput } from '../common/UI';
import { redactUrl } from '../common/HttpLogFormat';
import { httpGet, HttpResponse } from './HttpClient';

const GITHUB_API_BASE = 'https://api.github.com';
const GITHUB_SCOPES = ['read:user'];
const TOKEN_HOSTS = ['api.github.com', 'raw.githubusercontent.com'];

let cachedToken: string | undefined;
let tokenResolved = false;

/**
 * Clears the cached GitHub session whenever the user signs in or out.
 */
export function registerGitHubAuthListener(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.authentication.onDidChangeSessions((event) => {
      if (event.provider.id === 'github') {
        logToOutput('[GitHub] GitHub sign-in changed; session will be re-read on the next request');
        cachedToken = undefined;
        tokenResolved = false;
      }
    })
  );
}

/**
 * Prompts the user to sign in to GitHub. Signed-in requests get 5,000 requests per hour instead of 60.
 */
export async function signInToGitHub(): Promise<boolean> {
  try {
    const session = await vscode.authentication.getSession('github', GITHUB_SCOPES, { createIfNone: true });
    cachedToken = session.accessToken;
    tokenResolved = true;
    logToOutput(`[GitHub] Signed in as ${session.account.label}`);
    return true;
  } catch (error) {
    logToOutput(`[GitHub] Sign-in cancelled or failed: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
}

async function getToken(): Promise<string | undefined> {
  if (tokenResolved) {
    return cachedToken;
  }

  try {
    // silent: reuse an existing session only, never prompt.
    const session = await vscode.authentication.getSession('github', GITHUB_SCOPES, { silent: true });
    cachedToken = session?.accessToken;
    logToOutput(session
      ? `[GitHub] Using signed-in GitHub session (${session.account.label}): 5,000 requests/hour`
      : '[GitHub] No GitHub session: anonymous requests, 60/hour per IP');
  } catch (error) {
    cachedToken = undefined;
    logToOutput(`[GitHub] Could not read GitHub session, continuing anonymously: ${error instanceof Error ? error.message : String(error)}`);
  }

  tokenResolved = true;
  return cachedToken;
}

function describeFailure(response: HttpResponse, url: string): Error {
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

  return new Error(`GitHub request failed (${response.statusCode}): ${redactUrl(url)}`);
}

async function githubGet(url: string, accept: string): Promise<HttpResponse> {
  const token = await getToken();
  const response = await httpGet(url, {
    headers: { Accept: accept, 'X-GitHub-Api-Version': '2022-11-28' },
    sensitiveHeaders: token ? { Authorization: `Bearer ${token}` } : undefined,
    sensitiveHosts: TOKEN_HOSTS,
    label: 'GitHub'
  });

  if (response.statusCode < 200 || response.statusCode >= 300) {
    const failure = describeFailure(response, url);
    logToOutput(`[GitHub] ${failure.message}`);
    throw failure;
  }

  const remaining = Number(response.headers['x-ratelimit-remaining']);
  if (Number.isFinite(remaining) && remaining > 0 && remaining <= 10) {
    logToOutput(`[GitHub] Warning: only ${remaining} GitHub API requests left this hour${cachedToken ? '' : '. Sign in to GitHub to raise the limit.'}`);
  }

  return response;
}

/**
 * GET a GitHub API path (e.g. "/repos/owner/repo") or absolute GitHub URL and parse JSON.
 */
export async function githubGetJson(pathOrUrl: string): Promise<unknown> {
  const url = pathOrUrl.startsWith('https://') ? pathOrUrl : `${GITHUB_API_BASE}${pathOrUrl}`;
  const response = await githubGet(url, 'application/vnd.github+json');
  return JSON.parse(response.body.toString('utf8')) as unknown;
}

/**
 * Download raw file bytes from a GitHub download URL.
 */
export async function githubGetRaw(url: string): Promise<Buffer> {
  const response = await githubGet(url, 'application/vnd.github.raw');
  return response.body;
}
