"use strict";
// Pure helpers (no vscode import) so they can be unit tested.
Object.defineProperty(exports, "__esModule", { value: true });
exports.serializeForScript = serializeForScript;
exports.escapeHtml = escapeHtml;
/**
 * JSON for embedding inside an inline <script>. Escapes "<" so content such as a SKILL.md
 * containing "</script>" cannot close the tag, plus the line separators JSON allows but JS did not.
 */
function serializeForScript(value) {
    return JSON.stringify(value)
        .replace(/</g, '\\u003c')
        .replace(/\u2028/g, '\\u2028')
        .replace(/\u2029/g, '\\u2029');
}
function escapeHtml(text) {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}
//# sourceMappingURL=ScriptSafety.js.map