// Pure helpers (no vscode import) so they can be unit tested.

/**
 * JSON for embedding inside an inline <script>. Escapes "<" so content such as a SKILL.md
 * containing "</script>" cannot close the tag, plus the line separators JSON allows but JS did not.
 */
export function serializeForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
