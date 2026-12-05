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
const SkillLookup_1 = require("../common/SkillLookup");
const url = 'https://github.com/github/awesome-copilot/tree/main/skills/vscode-ext-commands';
const id = 'github-awesome-copilot-skills-vscode-ext-commands-skill-md';
(0, node_test_1.describe)('parseGitHubLocation', () => {
    (0, node_test_1.it)('reads owner, repo and skill folder from a tree URL', () => {
        assert.deepEqual((0, SkillLookup_1.parseGitHubLocation)(url), { owner: 'github', repo: 'awesome-copilot', folder: 'vscode-ext-commands' });
    });
    (0, node_test_1.it)('uses the folder above SKILL.md for a blob URL', () => {
        assert.equal((0, SkillLookup_1.parseGitHubLocation)('https://github.com/o/r/blob/main/skills/pdf/SKILL.md')?.folder, 'pdf');
    });
    (0, node_test_1.it)('falls back to the repo name for a repo URL', () => {
        assert.deepEqual((0, SkillLookup_1.parseGitHubLocation)('https://github.com/o/my-skill.git'), { owner: 'o', repo: 'my-skill', folder: 'my-skill' });
    });
    (0, node_test_1.it)('rejects non-GitHub and malformed URLs', () => {
        assert.equal((0, SkillLookup_1.parseGitHubLocation)('https://evilgithub.com/o/r'), null);
        assert.equal((0, SkillLookup_1.parseGitHubLocation)('not a url'), null);
        assert.equal((0, SkillLookup_1.parseGitHubLocation)(undefined), null);
    });
});
(0, node_test_1.describe)('buildSkillLookupQuery', () => {
    (0, node_test_1.it)('searches by folder name, narrowed to the GitHub owner', () => {
        assert.deepEqual((0, SkillLookup_1.buildSkillLookupQuery)({ githubUrl: url, name: 'VS Code commands' }), { q: 'vscode-ext-commands', creator: 'github' });
    });
    (0, node_test_1.it)('uses the name when there is no GitHub URL', () => {
        assert.deepEqual((0, SkillLookup_1.buildSkillLookupQuery)({ name: 'pdf' }), { q: 'pdf' });
    });
    (0, node_test_1.it)('never searches by id alone', () => {
        assert.equal((0, SkillLookup_1.buildSkillLookupQuery)({}), null);
    });
    (0, node_test_1.it)('drops a keyword without letters or digits but keeps the owner', () => {
        assert.deepEqual((0, SkillLookup_1.buildSkillLookupQuery)({ githubUrl: 'https://github.com/o/r/tree/main/---' }), { q: '', creator: 'o' });
        assert.equal((0, SkillLookup_1.buildSkillLookupQuery)({ name: '***' }), null);
    });
});
(0, node_test_1.describe)('isSameSkill', () => {
    (0, node_test_1.it)('matches by id', () => {
        assert.ok((0, SkillLookup_1.isSameSkill)({ id }, id, {}));
    });
    (0, node_test_1.it)('matches by GitHub URL ignoring case and trailing slash', () => {
        assert.ok((0, SkillLookup_1.isSameSkill)({ id: 'other', githubUrl: url.toUpperCase() + '/' }, id, { githubUrl: url }));
    });
    (0, node_test_1.it)('rejects a different skill', () => {
        assert.ok(!(0, SkillLookup_1.isSameSkill)({ id: 'other', githubUrl: 'https://github.com/o/r' }, id, { githubUrl: url }));
    });
});
//# sourceMappingURL=SkillLookup.test.js.map