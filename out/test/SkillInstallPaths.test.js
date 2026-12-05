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
const path = __importStar(require("node:path"));
const node_test_1 = require("node:test");
const SkillInstallPaths_1 = require("../common/SkillInstallPaths");
const ScriptSafety_1 = require("../common/ScriptSafety");
const home = path.resolve('/home/user');
const canonicalRoot = path.join(home, '.agents', 'skills');
const claude = { isUniversal: false, globalDir: path.join(home, '.claude', 'skills') };
const codex = { isUniversal: true, globalDir: path.join(home, '.codex', 'skills') };
(0, node_test_1.describe)('sanitizeSegment', () => {
    (0, node_test_1.it)('lowercases and replaces unsafe characters', () => {
        assert.equal((0, SkillInstallPaths_1.sanitizeSegment)('  My Skill/Name '), 'my-skill-name');
    });
    (0, node_test_1.it)('never yields a path traversal segment', () => {
        assert.equal((0, SkillInstallPaths_1.sanitizeSegment)('..'), 'skill');
        assert.equal((0, SkillInstallPaths_1.sanitizeSegment)('../../etc'), 'etc');
        assert.equal((0, SkillInstallPaths_1.sanitizeSegment)('.hidden'), 'hidden');
    });
    (0, node_test_1.it)('falls back to "skill" when nothing is left', () => {
        assert.equal((0, SkillInstallPaths_1.sanitizeSegment)('///'), 'skill');
    });
});
(0, node_test_1.describe)('planInstall', () => {
    (0, node_test_1.it)('global install for a universal agent uses the shared folder directly', () => {
        const plan = (0, SkillInstallPaths_1.planInstall)(codex, 'pdf', { kind: 'global', canonicalRoot });
        assert.equal(plan.canonicalPath, path.join(canonicalRoot, 'pdf'));
        assert.equal(plan.installPath, plan.canonicalPath);
        assert.equal(plan.needsLink, false);
    });
    (0, node_test_1.it)('global install for Claude Code links its own folder to the shared copy', () => {
        const plan = (0, SkillInstallPaths_1.planInstall)(claude, 'pdf', { kind: 'global', canonicalRoot });
        assert.equal(plan.canonicalPath, path.join(canonicalRoot, 'pdf'));
        assert.equal(plan.installPath, path.join(claude.globalDir, 'pdf'));
        assert.equal(plan.needsLink, true);
    });
    (0, node_test_1.it)('workspace install for Claude Code downloads straight into .claude/skills', () => {
        const skillsDir = path.resolve('/repo/.claude/skills');
        const plan = (0, SkillInstallPaths_1.planInstall)(claude, 'pdf', { kind: 'workspace', skillsDir });
        assert.equal(plan.installPath, path.join(skillsDir, 'pdf'));
        assert.equal(plan.canonicalPath, plan.installPath);
        assert.equal(plan.needsLink, false);
    });
    (0, node_test_1.it)('workspace install for a universal agent downloads into .agents/skills', () => {
        const skillsDir = path.resolve('/repo/.agents/skills');
        const plan = (0, SkillInstallPaths_1.planInstall)(codex, 'pdf', { kind: 'workspace', skillsDir });
        assert.equal(plan.installPath, path.join(skillsDir, 'pdf'));
        assert.equal(plan.needsLink, false);
    });
    (0, node_test_1.it)('keeps hostile ids inside the target folder', () => {
        const plan = (0, SkillInstallPaths_1.planInstall)(claude, '../../.ssh', { kind: 'global', canonicalRoot });
        assert.ok((0, SkillInstallPaths_1.isPathInside)(canonicalRoot, plan.canonicalPath));
        assert.ok((0, SkillInstallPaths_1.isPathInside)(claude.globalDir, plan.installPath));
    });
});
(0, node_test_1.describe)('discoveryRoots', () => {
    (0, node_test_1.it)('non-universal agents only scan their own folder', () => {
        assert.deepEqual((0, SkillInstallPaths_1.discoveryRoots)(claude, canonicalRoot), [claude.globalDir]);
    });
    (0, node_test_1.it)('universal agents also scan the shared folder', () => {
        assert.deepEqual((0, SkillInstallPaths_1.discoveryRoots)(codex, canonicalRoot), [codex.globalDir, canonicalRoot]);
    });
});
(0, node_test_1.describe)('isPathInside', () => {
    (0, node_test_1.it)('accepts the root and its children', () => {
        assert.ok((0, SkillInstallPaths_1.isPathInside)('/a/b', '/a/b'));
        assert.ok((0, SkillInstallPaths_1.isPathInside)('/a/b', '/a/b/c'));
    });
    (0, node_test_1.it)('rejects siblings with a shared prefix and parents', () => {
        assert.ok(!(0, SkillInstallPaths_1.isPathInside)('/a/b', '/a/bc'));
        assert.ok(!(0, SkillInstallPaths_1.isPathInside)('/a/b', '/a'));
    });
});
(0, node_test_1.describe)('serializeForScript', () => {
    (0, node_test_1.it)('cannot close the surrounding script tag', () => {
        const json = (0, ScriptSafety_1.serializeForScript)({ markdown: '</script><script>alert(1)</script>' });
        assert.ok(!json.includes('<'));
        assert.deepEqual(JSON.parse(json), { markdown: '</script><script>alert(1)</script>' });
    });
    (0, node_test_1.it)('escapes line and paragraph separators', () => {
        const json = (0, ScriptSafety_1.serializeForScript)({ text: 'a\u2028b\u2029c' });
        assert.ok(!json.includes('\u2028') && !json.includes('\u2029'));
        assert.equal(JSON.parse(json).text, 'a\u2028b\u2029c');
    });
});
(0, node_test_1.describe)('escapeHtml', () => {
    (0, node_test_1.it)('escapes markup characters', () => {
        assert.equal((0, ScriptSafety_1.escapeHtml)(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#039;&amp;&#039;&lt;/a&gt;');
    });
});
//# sourceMappingURL=SkillInstallPaths.test.js.map