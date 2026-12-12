import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lintCommits } from '../src/lint-commits.js';
import { defaults } from '../src/config.js';

let n = 0;
const commit = (subject, extra = {}) => {
  n += 1;
  return { hash: `h${n}`.padEnd(40, '0'), short: `h${n}`, subject, body: '', parents: ['p'], authorName: 'A', authorEmail: 'a@x.y', files: [{ path: 'src/a.js' }], ...extra };
};
const run = (...subjects) => lintCommits(subjects.map((s) => (typeof s === 'string' ? commit(s) : s)), defaults());

test('clean conventional commits pass', () => {
  const r = run('feat(cli): add --since', 'fix: handle empty input', 'docs: explain config');
  assert.equal(r.findings.length, 0);
  assert.equal(r.checked, 3);
});

test('non-conventional subjects get a suggested fix', () => {
  const r = run('Fixed crash when config is missing', 'Added retry option', 'Bump lodash from 1.0.0 to 1.0.1');
  assert.deepEqual(r.findings.map((f) => f.suggestion), [
    'fix: crash when config is missing',
    'feat: add retry option',
    'chore(deps): bump lodash from 1.0.0 to 1.0.1',
  ]);
});

test('vague subjects are told to describe the change', () => {
  const r = run('wip');
  assert.equal(r.findings[0].suggestion, null);
  assert.match(r.findings[0].message, /does not say what changed/);
});

test('unknown types suggest the nearest allowed type', () => {
  const r = run('feta: add cheese');
  const f = r.findings.find((x) => x.rule === 'type-enum');
  assert.equal(f && f.suggestion, 'feat: add cheese');
});

test('case, full stop and length are warnings', () => {
  const r = run('feat: Add a thing.', `fix: ${'x'.repeat(80)}`, `fix: ${'y'.repeat(120)}`);
  const ids = r.findings.map((f) => `${f.rule}:${f.severity}`);
  assert.ok(ids.includes('subject-case:warn'));
  assert.ok(ids.includes('subject-full-stop:warn'));
  assert.ok(ids.includes('header-length:warn'));
  assert.ok(ids.includes('header-length:error'));
});

test('merges, reverts and bots are skipped; fixups are flagged', () => {
  const r = run(
    commit('Merge pull request #1 from a/b', { parents: ['a', 'b'] }),
    'Revert "feat: x"',
    commit('chore(deps): bump x', { authorName: 'dependabot[bot]' }),
    'fixup! feat: add x',
  );
  assert.equal(r.skipped, 3);
  assert.equal(r.findings[0].rule, 'fixup-commit');
});

test('subject-case ignores proper nouns', () => {
  const r = run('feat(plugin): Claude Code plugin with a command', 'feat: GitHub API lookups');
  assert.equal(r.findings.filter((f) => f.rule === 'subject-case').length, 0);
});

test('scope list is enforced when configured', () => {
  const cfg = defaults();
  cfg.lint.scopes = ['cli', 'core'];
  const r = lintCommits([commit('feat(web): add page')], cfg);
  assert.equal(r.findings[0].rule, 'scope-enum');
});
