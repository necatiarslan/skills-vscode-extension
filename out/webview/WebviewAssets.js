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
exports.serializeForScript = exports.escapeHtml = void 0;
exports.getLocalResourceRoots = getLocalResourceRoots;
exports.getAssetUris = getAssetUris;
exports.getNonce = getNonce;
exports.getCsp = getCsp;
const crypto = __importStar(require("crypto"));
const vscode = __importStar(require("vscode"));
/**
 * Third-party webview assets are served from the extension's own node_modules instead of CDNs,
 * so the panels work offline and a compromised CDN cannot inject code.
 */
const VENDOR_DIRS = [
    ['node_modules', '@vscode-elements', 'elements', 'dist'],
    ['node_modules', 'markdown-it', 'dist', 'browser'],
    ['node_modules', '@vscode', 'codicons', 'dist']
];
function getLocalResourceRoots(extensionUri) {
    return [
        vscode.Uri.joinPath(extensionUri, 'media', 'extension'),
        ...VENDOR_DIRS.map((segments) => vscode.Uri.joinPath(extensionUri, ...segments))
    ];
}
function getAssetUris(webview, extensionUri) {
    return {
        elementsScript: webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, ...VENDOR_DIRS[0], 'bundled.js')),
        markdownItModule: webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, ...VENDOR_DIRS[1], 'markdown-it.esm.min.mjs')),
        codiconCss: webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, ...VENDOR_DIRS[2], 'codicon.css'))
    };
}
function getNonce() {
    return crypto.randomBytes(16).toString('base64').replace(/[^A-Za-z0-9]/g, '');
}
/**
 * Scripts run only from the extension (cspSource) or with the per-render nonce. Inline style
 * attributes stay allowed because the panels' templates use them.
 */
function getCsp(webview, nonce) {
    return [
        "default-src 'none'",
        `script-src 'nonce-${nonce}' ${webview.cspSource}`,
        `style-src ${webview.cspSource} 'unsafe-inline'`,
        `font-src ${webview.cspSource}`,
        `img-src ${webview.cspSource} https: data:`
    ].join('; ');
}
var ScriptSafety_1 = require("../common/ScriptSafety");
Object.defineProperty(exports, "escapeHtml", { enumerable: true, get: function () { return ScriptSafety_1.escapeHtml; } });
Object.defineProperty(exports, "serializeForScript", { enumerable: true, get: function () { return ScriptSafety_1.serializeForScript; } });
//# sourceMappingURL=WebviewAssets.js.map