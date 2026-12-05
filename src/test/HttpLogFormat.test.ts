import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatBytes, redactUrl } from '../common/HttpLogFormat';

describe('redactUrl', () => {
  it('hides secret-looking query values and keeps the rest', () => {
    const out = redactUrl('https://raw.githubusercontent.com/o/r/main/SKILL.md?token=ABC123&ref=main');
    assert.ok(!out.includes('ABC123'));
    assert.ok(out.includes('token=***'));
    assert.ok(out.includes('ref=main'));
  });

  it('hides credentials embedded in the URL', () => {
    const out = redactUrl('https://user:pass@example.com/x');
    assert.ok(!out.includes('pass') && !out.includes('user:'));
  });

  it('leaves ordinary URLs unchanged', () => {
    const url = 'https://api.github.com/repos/o/r/commits?sha=main&per_page=1&path=skills%2Fpdf';
    assert.equal(redactUrl(url), url);
  });

  it('still redacts strings that are not valid URLs', () => {
    assert.equal(redactUrl('not a url?api_key=xyz'), 'not a url?api_key=***');
  });
});

describe('formatBytes', () => {
  it('uses B, KB and MB', () => {
    assert.equal(formatBytes(512), '512 B');
    assert.equal(formatBytes(2048), '2.0 KB');
    assert.equal(formatBytes(3 * 1024 * 1024), '3.0 MB');
  });
});
