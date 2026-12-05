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
const assert = __importStar(require("node:assert/strict"));
const node_test_1 = require("node:test");
const HttpLogFormat_1 = require("../common/HttpLogFormat");
(0, node_test_1.describe)('redactUrl', () => {
    (0, node_test_1.it)('hides secret-looking query values and keeps the rest', () => {
        const out = (0, HttpLogFormat_1.redactUrl)('https://raw.githubusercontent.com/o/r/main/SKILL.md?token=ABC123&ref=main');
        assert.ok(!out.includes('ABC123'));
        assert.ok(out.includes('token=***'));
        assert.ok(out.includes('ref=main'));
    });
    (0, node_test_1.it)('hides credentials embedded in the URL', () => {
        const out = (0, HttpLogFormat_1.redactUrl)('https://user:pass@example.com/x');
        assert.ok(!out.includes('pass') && !out.includes('user:'));
    });
    (0, node_test_1.it)('leaves ordinary URLs unchanged', () => {
        const url = 'https://api.github.com/repos/o/r/commits?sha=main&per_page=1&path=skills%2Fpdf';
        assert.equal((0, HttpLogFormat_1.redactUrl)(url), url);
    });
    (0, node_test_1.it)('still redacts strings that are not valid URLs', () => {
        assert.equal((0, HttpLogFormat_1.redactUrl)('not a url?api_key=xyz'), 'not a url?api_key=***');
    });
});
(0, node_test_1.describe)('formatBytes', () => {
    (0, node_test_1.it)('uses B, KB and MB', () => {
        assert.equal((0, HttpLogFormat_1.formatBytes)(512), '512 B');
        assert.equal((0, HttpLogFormat_1.formatBytes)(2048), '2.0 KB');
        assert.equal((0, HttpLogFormat_1.formatBytes)(3 * 1024 * 1024), '3.0 MB');
    });
});
//# sourceMappingURL=HttpLogFormat.test.js.map