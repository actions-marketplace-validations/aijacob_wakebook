import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { filterNoise, isBot, isReleaseCommit, revertedHash, DEFAULT_BOTS, DEFAULT_FILTERS } from '../src/filter.js';
import { bumpFiles } from '../src/bump.js';
import { parseLog } from '../src/git.js';
import { imperative } from '../src/text.js';

let n = 0;
const mk = (subject, extra = {}) => {
  n += 1;
  const hash = String(n).padStart(40, 'a');
  return { hash, short: hash.slice(0, 7), parents: ['p'], authorName: 'A', authorEmail: 'a@x.y', subject, body: '', files: [{ path: 'src/x.js' }], ...extra };
};
const opts = { cwd: process.cwd(), filters: { ...DEFAULT_FILTERS, formatting: false }, bots: DEFAULT_BOTS };

test('a revert of a revert brings the first change back', () => {
  const a = mk('Add cache');
  const r1 = mk(`Revert "Add cache"`, { body: `This reverts commit ${a.hash}.` });
  const r2 = mk(`Revert "Revert "Add cache""`, { body: `This reverts commit ${r1.hash}.` });
  const { kept, dropped } = filterNoise([r2, r1, a], opts);
  assert.deepEqual(kept.map((c) => c.subject), ['Add cache']);
  assert.equal(dropped.length, 2);
});

test('a revert of something outside the range is kept', () => {
  const r = mk('Revert "Add old thing"', { body: 'This reverts commit 1234567890abcdef1234567890abcdef12345678.' });
  assert.equal(filterNoise([r], opts).kept.length, 1);
  assert.equal(revertedHash(r), '1234567890abcdef1234567890abcdef12345678');
});

test('bots by name, email or [bot] suffix', () => {
  assert.ok(isBot({ authorName: 'dependabot[bot]', authorEmail: 'x' }, DEFAULT_BOTS));
  assert.ok(isBot({ authorName: 'Renovate Bot', authorEmail: 'bot@renovateapp.com' }, DEFAULT_BOTS));
  assert.ok(isBot({ authorName: 'someone', authorEmail: '41898282+github-actions[bot]@users.noreply.github.com' }, DEFAULT_BOTS));
  assert.ok(!isBot({ authorName: 'Robert', authorEmail: 'rob@x.y' }, DEFAULT_BOTS));
});

test('release commits', () => {
  for (const s of ['1.2.3', 'v1.2.3', 'Release 1.2.3', 'chore(release): 1.2.3', 'chore: release v2.0.0', 'release']) assert.ok(isReleaseCommit(s), s);
  for (const s of ['Add release notes page', 'fix: release lock on exit']) assert.ok(!isReleaseCommit(s), s);
});

test('empty, lockfile-only and merge commits are dropped', () => {
  const { dropped } = filterNoise([
    mk('Empty', { files: [] }),
    mk('Lock', { files: [{ path: 'yarn.lock' }] }),
    mk('Merge branch main', { parents: ['a', 'b'] }),
  ], opts);
  assert.deepEqual(dropped.map((d) => d.reason), ['empty', 'lockfile-only', 'merge']);
});

test('parseLog reads numstat including binary files', () => {
  const RS = '\x1e';
  const US = '\x1f';
  const out = `${RS}${'a'.repeat(40)}${US}${'b'.repeat(40)}${US}Ann${US}ann@x.y${US}2026-01-01T00:00:00+00:00${US}feat: x${US}Body line${US}\n\n3\t1\tsrc/a.js\n-\t-\tlogo.png\n`;
  const [c] = parseLog(out);
  assert.equal(c.subject, 'feat: x');
  assert.equal(c.body, 'Body line');
  assert.deepEqual(c.files, [{ path: 'src/a.js', added: 3, deleted: 1 }, { path: 'logo.png', added: null, deleted: null }]);
});

test('imperative turns leading past tense into the imperative', () => {
  assert.equal(imperative('Fixed crash'), 'Fix crash');
  assert.equal(imperative('added a flag'), 'add a flag');
  assert.equal(imperative('Parser fixes'), 'Parser fixes');
});

test('bumpFiles writes package.json, lockfile, plugin and marketplace versions', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wakebook-bump-'));
  writeFileSync(join(dir, 'package.json'), '{\n    "name": "x",\n    "version": "1.0.0"\n}\n');
  writeFileSync(join(dir, 'package-lock.json'), JSON.stringify({ name: 'x', version: '1.0.0', packages: { '': { version: '1.0.0' } } }, null, 2));
  mkdirSync(join(dir, '.claude-plugin'));
  writeFileSync(join(dir, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'x', version: '1.0.0' }));
  writeFileSync(join(dir, '.claude-plugin', 'marketplace.json'), JSON.stringify({ name: 'x', plugins: [{ name: 'x', version: '1.0.0' }] }));
  writeFileSync(join(dir, 'Cargo.toml'), '[package]\nname = "x"\nversion = "1.0.0"\n');
  const changed = bumpFiles(dir, ['package.json', 'package-lock.json', '.claude-plugin/plugin.json', '.claude-plugin/marketplace.json', 'Cargo.toml', 'missing.json'], '1.1.0');
  assert.equal(changed.length, 5);
  assert.match(readFileSync(join(dir, 'package.json'), 'utf8'), /^\{\n {4}"name"/, 'keeps 4-space indent');
  assert.equal(JSON.parse(readFileSync(join(dir, 'package-lock.json'), 'utf8')).packages[''].version, '1.1.0');
  assert.equal(JSON.parse(readFileSync(join(dir, '.claude-plugin', 'marketplace.json'), 'utf8')).plugins[0].version, '1.1.0');
  assert.match(readFileSync(join(dir, 'Cargo.toml'), 'utf8'), /version = "1\.1\.0"/);
});
