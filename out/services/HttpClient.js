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
exports.USER_AGENT = void 0;
exports.setHttpLogger = setHttpLogger;
exports.httpGet = httpGet;
const https = __importStar(require("https"));
const url_1 = require("url");
const HttpLogFormat_1 = require("../common/HttpLogFormat");
const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_REDIRECTS = 5;
exports.USER_AGENT = 'Skills-VSCode-Extension/1.0';
let logger = () => undefined;
let requestCounter = 0;
/**
 * Route request logs somewhere (the extension sends them to the AI-Skills-Log output channel).
 * Kept as a hook so this module does not depend on vscode.
 */
function setHttpLogger(next) {
    logger = next;
}
/**
 * GET a URL over HTTPS with a timeout and redirect support.
 * Sensitive headers are dropped as soon as a redirect leaves the allowed hosts.
 * Every request, redirect, response and failure is logged; header values and secret-looking
 * query parameters never are.
 */
function httpGet(url, options = {}) {
    requestCounter += 1;
    const tag = `[HTTP #${requestCounter}]${options.label ? ` [${options.label}]` : ''}`;
    return requestWithRedirects(url, options, options.maxRedirects ?? DEFAULT_MAX_REDIRECTS, tag);
}
function requestWithRedirects(url, options, redirectsLeft, tag) {
    return new Promise((resolve, reject) => {
        let parsed;
        try {
            parsed = new url_1.URL(url);
        }
        catch {
            logger(`${tag} invalid URL: ${(0, HttpLogFormat_1.redactUrl)(url)}`);
            reject(new Error(`Invalid URL: ${(0, HttpLogFormat_1.redactUrl)(url)}`));
            return;
        }
        const safeUrl = (0, HttpLogFormat_1.redactUrl)(parsed.toString());
        if (parsed.protocol !== 'https:') {
            logger(`${tag} refused non-HTTPS request: ${safeUrl}`);
            reject(new Error(`Refusing non-HTTPS request: ${safeUrl}`));
            return;
        }
        const headers = { 'User-Agent': exports.USER_AGENT, ...(options.headers || {}) };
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
                const nextUrl = new url_1.URL(location, parsed).toString();
                logger(`${tag} ↪ ${statusCode} after ${elapsed()}, redirect to ${(0, HttpLogFormat_1.redactUrl)(nextUrl)}`);
                if (redirectsLeft <= 0) {
                    logger(`${tag} ✗ too many redirects`);
                    reject(new Error(`Too many redirects: ${safeUrl}`));
                    return;
                }
                requestWithRedirects(nextUrl, options, redirectsLeft - 1, tag).then(resolve, reject);
                return;
            }
            const chunks = [];
            response.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
            response.on('error', (error) => {
                logger(`${tag} ✗ response stream failed after ${elapsed()}: ${error.message}`);
                reject(error);
            });
            response.on('end', () => {
                const body = Buffer.concat(chunks);
                const outcome = statusCode >= 200 && statusCode < 300 ? '←' : '✗';
                logger(`${tag} ${outcome} ${statusCode} ${response.statusMessage || ''} in ${elapsed()}, ${(0, HttpLogFormat_1.formatBytes)(body.length)}${rateLimitNote(response.headers)}`.replace(/ {2,}/g, ' '));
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
function rateLimitNote(headers) {
    const notes = [];
    const add = (prefix, label) => {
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
//# sourceMappingURL=HttpClient.js.map