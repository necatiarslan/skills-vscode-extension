import * as https from 'https';
import { URL } from 'url';
import { formatBytes, redactUrl } from '../common/HttpLogFormat';

export interface HttpResponse {
  statusCode: number;
  statusMessage: string;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
}

export interface HttpGetOptions {
  headers?: Record<string, string>;
  /** Headers sent only while the request stays on one of these hosts (e.g. Authorization). */
  sensitiveHeaders?: Record<string, string>;
  sensitiveHosts?: string[];
  timeoutMs?: number;
  maxRedirects?: number;
  /** Short name of the service for the log, e.g. "GitHub" or "SkillsMP". */
  label?: string;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_REDIRECTS = 5;
export const USER_AGENT = 'Skills-VSCode-Extension/1.0';

type HttpLogger = (message: string) => void;
let logger: HttpLogger = () => undefined;
let requestCounter = 0;

/**
 * Route request logs somewhere (the extension sends them to the AI-Skills-Log output channel).
 * Kept as a hook so this module does not depend on vscode.
 */
export function setHttpLogger(next: HttpLogger): void {
  logger = next;
}

/**
 * GET a URL over HTTPS with a timeout and redirect support.
 * Sensitive headers are dropped as soon as a redirect leaves the allowed hosts.
 * Every request, redirect, response and failure is logged; header values and secret-looking
 * query parameters never are.
 */
export function httpGet(url: string, options: HttpGetOptions = {}): Promise<HttpResponse> {
  requestCounter += 1;
  const tag = `[HTTP #${requestCounter}]${options.label ? ` [${options.label}]` : ''}`;
  return requestWithRedirects(url, options, options.maxRedirects ?? DEFAULT_MAX_REDIRECTS, tag);
}

function requestWithRedirects(url: string, options: HttpGetOptions, redirectsLeft: number, tag: string): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      logger(`${tag} invalid URL: ${redactUrl(url)}`);
      reject(new Error(`Invalid URL: ${redactUrl(url)}`));
      return;
    }

    const safeUrl = redactUrl(parsed.toString());

    if (parsed.protocol !== 'https:') {
      logger(`${tag} refused non-HTTPS request: ${safeUrl}`);
      reject(new Error(`Refusing non-HTTPS request: ${safeUrl}`));
      return;
    }

    const headers: Record<string, string> = { 'User-Agent': USER_AGENT, ...(options.headers || {}) };
    const allowSensitive = (options.sensitiveHosts || []).includes(parsed.hostname.toLowerCase());
    const sendsAuth = allowSensitive && !!options.sensitiveHeaders && Object.keys(options.sensitiveHeaders).length > 0;
    if (sendsAuth) {
      Object.assign(headers, options.sensitiveHeaders);
    }

    const authNote = headers.Authorization || headers.authorization ? 'auth' : 'no auth';
    logger(`${tag} → GET ${safeUrl} (${authNote})`);

    const startedAt = Date.now();
    const elapsed = () => `${Date.now() - startedAt}ms`;
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

    const request = https.get(parsed, { headers }, (response) => {
      const statusCode = response.statusCode ?? 0;
      const location = response.headers.location;

      if (statusCode >= 300 && statusCode < 400 && location) {
        response.resume();
        const nextUrl = new URL(location, parsed).toString();
        logger(`${tag} ↪ ${statusCode} after ${elapsed()}, redirect to ${redactUrl(nextUrl)}`);

        if (redirectsLeft <= 0) {
          logger(`${tag} ✗ too many redirects`);
          reject(new Error(`Too many redirects: ${safeUrl}`));
          return;
        }

        requestWithRedirects(nextUrl, options, redirectsLeft - 1, tag).then(resolve, reject);
        return;
      }

      const chunks: Buffer[] = [];
      response.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
      response.on('error', (error) => {
        logger(`${tag} ✗ response stream failed after ${elapsed()}: ${error.message}`);
        reject(error);
      });
      response.on('end', () => {
        const body = Buffer.concat(chunks);
        const outcome = statusCode >= 200 && statusCode < 300 ? '←' : '✗';
        logger(`${tag} ${outcome} ${statusCode} ${response.statusMessage || ''} in ${elapsed()}, ${formatBytes(body.length)}${rateLimitNote(response.headers)}`.replace(/ {2,}/g, ' '));
        resolve({
          statusCode,
          statusMessage: response.statusMessage || '',
          headers: response.headers,
          body
        });
      });
    });

    request.setTimeout(timeoutMs, () => {
      request.destroy(new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s: ${parsed.origin}${parsed.pathname}`));
    });
    request.on('error', (error) => {
      logger(`${tag} ✗ failed after ${elapsed()}: ${error.message}`);
      reject(error);
    });
  });
}

/**
 * Remaining quota, when the service reports it: GitHub uses x-ratelimit-*, SkillsMP uses
 * x-ratelimit-daily-* (and x-ratelimit-monthly-* on paid plans).
 */
function rateLimitNote(headers: Record<string, string | string[] | undefined>): string {
  const notes: string[] = [];
  const add = (prefix: string, label: string) => {
    const remaining = headers[`${prefix}-remaining`];
    const limit = headers[`${prefix}-limit`];
    if (typeof remaining !== 'string' || typeof limit !== 'string') {
      return;
    }

    const reset = Number(headers[`${prefix}-reset`]);
    const resetNote = Number.isFinite(reset) && Number(remaining) === 0
      ? `, resets ${new Date(reset * 1000).toLocaleString()}`
      : '';
    notes.push(`${label} ${remaining}/${limit} left${resetNote}`);
  };

  add('x-ratelimit', 'rate limit');
  add('x-ratelimit-daily', 'daily quota');
  add('x-ratelimit-monthly', 'monthly quota');
  return notes.length > 0 ? `, ${notes.join(', ')}` : '';
}
