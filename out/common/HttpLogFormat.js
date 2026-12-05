"use strict";
// Pure helpers for request logs (no vscode import) so they can be unit tested.
Object.defineProperty(exports, "__esModule", { value: true });
exports.redactUrl = redactUrl;
exports.formatBytes = formatBytes;
const SECRET_PARAM = /token|key|secret|sig|signature|password|auth|code|credential/i;
/**
 * URL safe to write to a log: credentials in the URL and secret-looking query values are replaced.
 * GitHub download URLs for private repositories, for example, carry a "?token=" parameter.
 */
function redactUrl(raw) {
    let url;
    try {
        url = new URL(raw);
    }
    catch {
        return raw.replace(/([?&][^=&]*(?:token|key|secret|sig|password|auth)[^=&]*=)[^&]*/gi, '$1***');
    }
    if (url.username || url.password) {
        url.username = '***';
        url.password = '';
    }
    for (const name of Array.from(url.searchParams.keys())) {
        if (SECRET_PARAM.test(name)) {
            url.searchParams.set(name, '***');
        }
    }
    return url.toString();
}
function formatBytes(bytes) {
    if (bytes < 1024) {
        return `${bytes} B`;
    }
    if (bytes < 1024 * 1024) {
        return `${(bytes / 1024).toFixed(1)} KB`;
    }
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
//# sourceMappingURL=HttpLogFormat.js.map