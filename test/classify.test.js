import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, parseConventional, splitBody, fileCategory, sectionFor, DEFAULT_VISIBLE_TYPES } from '../src/classify.js';

const c = (subject, files = ['src/a.js'], body = '') => ({ subject, body, files: files.map((path) => ({ path })) });

test('parses conventional subjects with scope and bang', () => {
  assert.deepEqual(parseConventional('feat(cli)!: add --since'), { type: 'feat', scope: 'cli', bang: true, description: 'add --since' });
  assert.deepEqual(parseConventional('fix: x'), { type: 'fix', scope: null, bang: false, description: 'x' });
  assert.equal(parseConventional('Add a thing'), null);
  assert.equal(parseConventional('feat:'), null);
});

test('conventional commits are high confidence', () => {
  const r = classify(c('feat(upload): add retries'));
  assert.equal(r.type, 'feat');
  assert.equal(r.scope, 'upload');
  assert.equal(r.confidence, 'high');
  assert.equal(r.source, 'conventional');
});

test('BREAKING CHANGE footer marks breaking and keeps the note', () => {
  const r = classify(c('feat: env tokens', ['src/a.js'], 'Body text.\n\nBREAKING CHANGE: the --token flag is gone.\nSigned-off-by: A <a@b.c>'));
  assert.equal(r.breaking, true);
  assert.equal(r.breakingNote, 'the --token flag is gone.');
  assert.ok(r.reasons.includes('breaking-footer'));
});

test('splitBody strips trailers and Generated with lines', () => {
  const r = splitBody('Explains why.\n\nGenerated with SomeTool\n\nCo-authored-by: X <x@y.z>\nSigned-off-by: Y <y@z.w>');
  assert.equal(r.text, 'Explains why.');
  assert.equal(r.trailers.length, 3);
});

test('splitBody keeps a body line that only looks like a trailer when prose follows', () => {
  const r = splitBody('Note: this is prose\nand it continues here.');
  assert.equal(r.text, 'Note: this is prose\nand it continues here.');
});

test('file categories', () => {
  assert.equal(fileCategory([{ path: 'README.md' }, { path: 'docs/guide.md' }]), 'docs');
  assert.equal(fileCategory([{ path: 'test/a.test.js' }, { path: 'src/__tests__/b.js' }]), 'test');
  assert.equal(fileCategory([{ path: '.github/workflows/ci.yml' }]), 'ci');
  assert.equal(fileCategory([{ path: 'package-lock.json' }]), 'lockfile');
  assert.equal(fileCategory([{ path: 'package.json' }, { path: 'yarn.lock' }]), 'deps');
  assert.equal(fileCategory([{ path: 'src/a.js' }, { path: 'README.md' }]), 'source');
  assert.equal(fileCategory([]), 'empty');
});

test('non-conventional: files decide before keywords', () => {
  const r = classify(c('Add tests for parser', ['test/parser.test.js']));
  assert.equal(r.type, 'test');
  assert.equal(r.source, 'files');
  assert.equal(r.confidence, 'high');
});

test('non-conventional: leading verbs give medium confidence', () => {
  assert.equal(classify(c('Fixed crash on empty config')).type, 'fix');
  assert.equal(classify(c('Add retry option')).type, 'feat');
  assert.equal(classify(c('Remove sync API')).type, 'remove');
  assert.equal(classify(c('Add retry option')).confidence, 'medium');
});

test('non-conventional: keywords elsewhere give low confidence', () => {
  const r = classify(c('Parser now handles the crash on BOM input'));
  assert.equal(r.type, 'fix');
  assert.equal(r.confidence, 'low');
});

test('unknown subjects fall back to a low-confidence change', () => {
  const r = classify(c('Streaming parser'));
  assert.equal(r.type, 'change');
  assert.equal(r.source, 'fallback');
  assert.equal(r.confidence, 'low');
});

test('PR labels classify non-conventional commits', () => {
  const r = classify(c('Something vague'), { title: 'Something vague', labels: ['bug'] });
  assert.equal(r.type, 'fix');
  assert.equal(r.source, 'labels');
  const b = classify(c('Something'), { title: 'Something', labels: ['enhancement', 'breaking change'] });
  assert.equal(b.type, 'feat');
  assert.equal(b.breaking, true);
});

test('a conventional PR title wins over a messy commit subject', () => {
  const r = classify(c('wip'), { title: 'feat(api): add batch endpoint (#40)', labels: [] });
  assert.equal(r.type, 'feat');
  assert.equal(r.scope, 'api');
  assert.equal(r.source, 'pr-title');
});

test('revert subjects classify as reverts', () => {
  const r = classify(c('Revert "feat: add cache"'));
  assert.equal(r.type, 'revert');
  assert.match(r.description, /add cache/);
});

test('sections follow Keep a Changelog', () => {
  const s = (subject) => sectionFor(classify(c(subject)), DEFAULT_VISIBLE_TYPES);
  assert.equal(s('feat: a'), 'Added');
  assert.equal(s('fix: a'), 'Fixed');
  assert.equal(s('perf: a'), 'Changed');
  assert.equal(s('deprecate: a'), 'Deprecated');
  assert.equal(s('remove: a'), 'Removed');
  assert.equal(s('security: a'), 'Security');
  assert.equal(s('fix(security): escape names'), 'Security');
  assert.equal(s('fix: patch CVE-2026-1234 in parser'), 'Security');
  assert.equal(s('docs: a'), null);
  assert.equal(s('chore: a'), null);
  assert.equal(s('refactor!: drop old API'), 'Changed');
});
