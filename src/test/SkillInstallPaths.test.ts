import * as assert from 'node:assert/strict';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import { discoveryRoots, isPathInside, planInstall, sanitizeSegment } from '../common/SkillInstallPaths';
import { escapeHtml, serializeForScript } from '../common/ScriptSafety';

const home = path.resolve('/home/user');
const canonicalRoot = path.join(home, '.agents', 'skills');
const claude = { isUniversal: false, globalDir: path.join(home, '.claude', 'skills') };
const codex = { isUniversal: true, globalDir: path.join(home, '.codex', 'skills') };

describe('sanitizeSegment', () => {
  it('lowercases and replaces unsafe characters', () => {
    assert.equal(sanitizeSegment('  My Skill/Name '), 'my-skill-name');
  });

  it('never yields a path traversal segment', () => {
    assert.equal(sanitizeSegment('..'), 'skill');
    assert.equal(sanitizeSegment('../../etc'), 'etc');
    assert.equal(sanitizeSegment('.hidden'), 'hidden');
  });

  it('falls back to "skill" when nothing is left', () => {
    assert.equal(sanitizeSegment('///'), 'skill');
  });
});

describe('planInstall', () => {
  it('global install for a universal agent uses the shared folder directly', () => {
    const plan = planInstall(codex, 'pdf', { kind: 'global', canonicalRoot });
    assert.equal(plan.canonicalPath, path.join(canonicalRoot, 'pdf'));
    assert.equal(plan.installPath, plan.canonicalPath);
    assert.equal(plan.needsLink, false);
  });

  it('global install for Claude Code links its own folder to the shared copy', () => {
    const plan = planInstall(claude, 'pdf', { kind: 'global', canonicalRoot });
    assert.equal(plan.canonicalPath, path.join(canonicalRoot, 'pdf'));
    assert.equal(plan.installPath, path.join(claude.globalDir, 'pdf'));
    assert.equal(plan.needsLink, true);
  });

  it('workspace install for Claude Code downloads straight into .claude/skills', () => {
    const skillsDir = path.resolve('/repo/.claude/skills');
    const plan = planInstall(claude, 'pdf', { kind: 'workspace', skillsDir });
    assert.equal(plan.installPath, path.join(skillsDir, 'pdf'));
    assert.equal(plan.canonicalPath, plan.installPath);
    assert.equal(plan.needsLink, false);
  });

  it('workspace install for a universal agent downloads into .agents/skills', () => {
    const skillsDir = path.resolve('/repo/.agents/skills');
    const plan = planInstall(codex, 'pdf', { kind: 'workspace', skillsDir });
    assert.equal(plan.installPath, path.join(skillsDir, 'pdf'));
    assert.equal(plan.needsLink, false);
  });

  it('keeps hostile ids inside the target folder', () => {
    const plan = planInstall(claude, '../../.ssh', { kind: 'global', canonicalRoot });
    assert.ok(isPathInside(canonicalRoot, plan.canonicalPath));
    assert.ok(isPathInside(claude.globalDir, plan.installPath));
  });
});

describe('discoveryRoots', () => {
  it('non-universal agents only scan their own folder', () => {
    assert.deepEqual(discoveryRoots(claude, canonicalRoot), [claude.globalDir]);
  });

  it('universal agents also scan the shared folder', () => {
    assert.deepEqual(discoveryRoots(codex, canonicalRoot), [codex.globalDir, canonicalRoot]);
  });
});

describe('isPathInside', () => {
  it('accepts the root and its children', () => {
    assert.ok(isPathInside('/a/b', '/a/b'));
    assert.ok(isPathInside('/a/b', '/a/b/c'));
  });

  it('rejects siblings with a shared prefix and parents', () => {
    assert.ok(!isPathInside('/a/b', '/a/bc'));
    assert.ok(!isPathInside('/a/b', '/a'));
  });
});

describe('serializeForScript', () => {
  it('cannot close the surrounding script tag', () => {
    const json = serializeForScript({ markdown: '</script><script>alert(1)</script>' });
    assert.ok(!json.includes('<'));
    assert.deepEqual(JSON.parse(json), { markdown: '</script><script>alert(1)</script>' });
  });

  it('escapes line and paragraph separators', () => {
    const json = serializeForScript({ text: 'a\u2028b\u2029c' });
    assert.ok(!json.includes('\u2028') && !json.includes('\u2029'));
    assert.equal(JSON.parse(json).text, 'a\u2028b\u2029c');
  });
});

describe('escapeHtml', () => {
  it('escapes markup characters', () => {
    assert.equal(escapeHtml(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#039;&amp;&#039;&lt;/a&gt;');
  });
});
