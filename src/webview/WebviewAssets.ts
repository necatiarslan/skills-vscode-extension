import * as crypto from 'crypto';
import * as vscode from 'vscode';

/**
 * Third-party webview assets are served from the extension's own node_modules instead of CDNs,
 * so the panels work offline and a compromised CDN cannot inject code.
 */
const VENDOR_DIRS: string[][] = [
  ['node_modules', '@vscode-elements', 'elements', 'dist'],
  ['node_modules', 'markdown-it', 'dist', 'browser'],
  ['node_modules', '@vscode', 'codicons', 'dist']
];

export interface WebviewAssetUris {
  elementsScript: vscode.Uri;
  markdownItModule: vscode.Uri;
  codiconCss: vscode.Uri;
}

export function getLocalResourceRoots(extensionUri: vscode.Uri): vscode.Uri[] {
  return [
    vscode.Uri.joinPath(extensionUri, 'media', 'extension'),
    ...VENDOR_DIRS.map((segments) => vscode.Uri.joinPath(extensionUri, ...segments))
  ];
}

export function getAssetUris(webview: vscode.Webview, extensionUri: vscode.Uri): WebviewAssetUris {
  return {
    elementsScript: webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, ...VENDOR_DIRS[0], 'bundled.js')),
    markdownItModule: webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, ...VENDOR_DIRS[1], 'markdown-it.esm.min.mjs')),
    codiconCss: webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, ...VENDOR_DIRS[2], 'codicon.css'))
  };
}

export function getNonce(): string {
  return crypto.randomBytes(16).toString('base64').replace(/[^A-Za-z0-9]/g, '');
}

/**
 * Scripts run only from the extension (cspSource) or with the per-render nonce. Inline style
 * attributes stay allowed because the panels' templates use them.
 */
export function getCsp(webview: vscode.Webview, nonce: string): string {
  return [
    "default-src 'none'",
    `script-src 'nonce-${nonce}' ${webview.cspSource}`,
    `style-src ${webview.cspSource} 'unsafe-inline'`,
    `font-src ${webview.cspSource}`,
    `img-src ${webview.cspSource} https: data:`
  ].join('; ');
}

export { escapeHtml, serializeForScript } from '../common/ScriptSafety';
