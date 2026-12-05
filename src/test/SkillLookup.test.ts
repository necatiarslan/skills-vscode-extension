import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildSkillLookupQuery, isSameSkill, parseGitHubLocation } from '../common/SkillLookup';

const url = 'https://github.com/github/awesome-copilot/tree/main/skills/vscode-ext-commands';
const id = 'github-awesome-copilot-skills-vscode-ext-commands-skill-md';

describe('parseGitHubLocation', () => {
  it('reads owner, repo and skill folder from a tree URL', () => {
    assert.deepEqual(parseGitHubLocation(url), { owner: 'github', repo: 'awesome-copilot', folder: 'vscode-ext-commands' });
  });

  it('uses the folder above SKILL.md for a blob URL', () => {
    assert.equal(parseGitHubLocation('https://github.com/o/r/blob/main/skills/pdf/SKILL.md')?.folder, 'pdf');
  });

  it('falls back to the repo name for a repo URL', () => {
    assert.deepEqual(parseGitHubLocation('https://github.com/o/my-skill.git'), { owner: 'o', repo: 'my-skill', folder: 'my-skill' });
  });

  it('rejects non-GitHub and malformed URLs', () => {
    assert.equal(parseGitHubLocation('https://evilgithub.com/o/r'), null);
    assert.equal(parseGitHubLocation('not a url'), null);
    assert.equal(parseGitHubLocation(undefined), null);
  });
});

describe('buildSkillLookupQuery', () => {
  it('searches by folder name, narrowed to the GitHub owner', () => {
    assert.deepEqual(buildSkillLookupQuery({ githubUrl: url, name: 'VS Code commands' }), { q: 'vscode-ext-commands', creator: 'github' });
  });

  it('uses the name when there is no GitHub URL', () => {
    assert.deepEqual(buildSkillLookupQuery({ name: 'pdf' }), { q: 'pdf' });
  });

  it('never searches by id alone', () => {
    assert.equal(buildSkillLookupQuery({}), null);
  });

  it('drops a keyword without letters or digits but keeps the owner', () => {
    assert.deepEqual(buildSkillLookupQuery({ githubUrl: 'https://github.com/o/r/tree/main/---' }), { q: '', creator: 'o' });
    assert.equal(buildSkillLookupQuery({ name: '***' }), null);
  });
});

describe('isSameSkill', () => {
  it('matches by id', () => {
    assert.ok(isSameSkill({ id }, id, {}));
  });

  it('matches by GitHub URL ignoring case and trailing slash', () => {
    assert.ok(isSameSkill({ id: 'other', githubUrl: url.toUpperCase() + '/' }, id, { githubUrl: url }));
  });

  it('rejects a different skill', () => {
    assert.ok(!isSameSkill({ id: 'other', githubUrl: 'https://github.com/o/r' }, id, { githubUrl: url }));
  });
});
