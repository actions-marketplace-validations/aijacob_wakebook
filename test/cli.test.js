import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fixtures, copyRepo, cli, fakeFetch } from './helpers.js';

const fx = fixtures();

test('--help and --version exit 0', async () => {
  assert.equal((await cli(['--help'])).code, 0);
  const v = await cli(['--version']);
  assert.match(v.stdout, /^\d+\.\d+\.\d+/);
});

test('unknown command and bad flag exit 2', async () => {
  assert.equal((await cli(['frobnicate', '-C', fx.conventional])).code, 2);
  assert.equal((await cli(['--nope'])).code, 2);
});

test('outside a git repo exits 2', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'wakebook-norepo-'));
  const r = await cli(['changelog', '-C', dir]);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /not a git repository/);
});

test('preview --json has the documented shape', async () => {
  const r = await cli(['-C', fx.conventional, '--json']);
  assert.equal(r.code, 0);
  const j = JSON.parse(r.stdout);
  for (const k of ['tool', 'repo', 'range', 'version', 'counts', 'entries', 'hidden', 'sections', 'dropped', 'contributors', 'changelog', 'release', 'posts', 'warnings']) {
    assert.ok(k in j, `missing ${k}`);
  }
  assert.equal(j.version.next, '2.0.0');
  assert.ok(j.entries.every((e) => typeof e.needsReview === 'boolean' && Array.isArray(e.reasons)));
  assert.ok(j.posts.x.text.length > 0);
  assert.ok(Array.isArray(j.posts.linkedin.findings));
});

test('preview text and markdown run', async () => {
  const t = await cli(['-C', fx.messy]);
  assert.equal(t.code, 0);
  assert.match(t.stdout, /Needs review/);
  const md = await cli(['-C', fx.messy, '--md']);
  assert.match(md.stdout, /^# wakebook preview/);
});

test('changelog previews by default and writes with --write', async () => {
  const dir = copyRepo(fx.conventional);
  const p = await cli(['changelog', '-C', dir]);
  assert.match(p.stdout, /## \[Unreleased\]/);
  assert.match(p.stderr, /preview only/);
  const w = await cli(['changelog', '-C', dir, '--write', '--release-as', '2.0.0']);
  assert.equal(w.code, 0);
  const text = readFileSync(join(dir, 'CHANGELOG.md'), 'utf8');
  assert.match(text, /^# Changelog/);
  assert.match(text, /## \[2\.0\.0\] - \d{4}-\d{2}-\d{2}/);
  assert.match(text, /\[2\.0\.0\]: https:\/\/github\.com\/acme\/conventional\/compare\/v1\.0\.0\.\.\.v2\.0\.0/);
});

test('version prints the next version; --bump writes package.json', async () => {
  const dir = copyRepo(fx.conventional);
  const r = await cli(['version', '-C', dir]);
  assert.equal(r.stdout.trim(), '2.0.0');
  const before = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).version;
  assert.equal(before, '1.0.0');
  const b = await cli(['version', '-C', dir, '--bump', '--json']);
  assert.deepEqual(JSON.parse(b.stdout).bumped, [{ file: 'package.json', from: '1.0.0', to: '2.0.0' }]);
  assert.equal(JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).version, '2.0.0');
});

test('release prints highlights, grouped list and contributors', async () => {
  const r = await cli(['release', '-C', fx.conventional]);
  assert.equal(r.code, 0);
  const iHigh = r.stdout.indexOf('## Highlights');
  const iList = r.stdout.indexOf("## What's changed");
  const iWho = r.stdout.indexOf('## Contributors');
  assert.ok(iHigh === 0 && iHigh < iList && iList < iWho);
  assert.match(r.stdout, /@devpatel/);
  assert.doesNotMatch(r.stdout, /\[bot\]/);
});

test('release --draft refuses without --yes when not interactive', async () => {
  const r = await cli(['release', '-C', fx.conventional, '--draft', '--token', 't']);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /without --yes/);
});

test('release --draft without a token exits 2', async () => {
  const r = await cli(['release', '-C', fx.conventional, '--draft', '--yes']);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /needs a GitHub token/);
});

test('release --draft --yes creates a draft and never publishes', async () => {
  const { impl, calls } = fakeFetch({
    'GET /pulls/*': () => ({ status: 404 }),
    'GET /commits/*': () => ({ json: [] }),
    'GET /releases?per_page=100': () => ({ json: [] }),
    'POST /releases': ({ body }) => ({ status: 201, json: { id: 1, html_url: `https://github.com/acme/conventional/releases/tag/${body.tag_name}` } }),
  });
  const r = await cli(['release', '-C', fx.conventional, '--draft', '--yes', '--token', 't'], { fetchImpl: impl });
  assert.equal(r.code, 0, r.stderr);
  const post = calls.find((c) => c.method === 'POST');
  assert.equal(post && post.body.draft, true);
  assert.equal(post && post.body.tag_name, 'v2.0.0');
  assert.match(post ? post.body.body : '', /## Highlights/);
});

test('release --draft asks for confirmation in a terminal', async () => {
  let asked = '';
  const r = await cli(['release', '-C', fx.conventional, '--draft', '--token', 't'], {
    isTTY: true,
    confirm: async (q) => { asked = q; return false; },
    fetchImpl: fakeFetch({}).impl,
  });
  assert.equal(r.code, 0);
  assert.match(asked, /will not be published/);
  assert.match(r.stderr, /cancelled/);
});

test('post validates its own output; failing posts exit 1', async () => {
  const x = await cli(['post', '--channel', 'x', '-C', fx.conventional]);
  assert.equal(x.code, 0);
  assert.ok(x.stdout.trim().length <= 280);
  const li = await cli(['post', '--channel', 'linkedin', '-C', fx.botHeavy]);
  assert.equal(li.code, 1, 'a tiny release cannot reach 120 words from templates');
  assert.match(li.stderr, /linkedin-words/);
  const thread = await cli(['post', '--channel', 'x', '--thread', '--json', '-C', fx.conventional]);
  const j = JSON.parse(thread.stdout);
  assert.ok(j.posts.length >= 2 && j.posts.length <= 5);
});

test('post rejects unknown channels', async () => {
  assert.equal((await cli(['post', '--channel', 'myspace', '-C', fx.conventional])).code, 2);
});

test('lint-post reads stdin and files', async () => {
  const bad = await cli(['lint-post', '-', '--channel', 'x', '-C', fx.conventional], { readStdin: async () => 'Thrilled to announce \u2014 v2' });
  assert.equal(bad.code, 1);
  assert.match(bad.stdout, /em-dash/);
  const dir = mkdtempSync(join(tmpdir(), 'wakebook-post-'));
  writeFileSync(join(dir, 'post.txt'), 'wakebook 0.1.0 is out: changelogs from messy git history. https://github.com/aijacob/wakebook');
  const ok = await cli(['lint-post', 'post.txt', '--channel', 'x', '-C', dir]);
  assert.equal(ok.code, 0);
  assert.match(ok.stdout, /clean/);
  const missing = await cli(['lint-post', 'nope.txt', '--channel', 'x', '-C', dir]);
  assert.equal(missing.code, 2);
  assert.match(missing.stderr, /file not found: nope\.txt/);
});

test('lint-commits exit codes follow --fail-on', async () => {
  assert.equal((await cli(['lint-commits', '-C', fx.conventional])).code, 0);
  assert.equal((await cli(['lint-commits', '-C', fx.messy])).code, 1);
  assert.equal((await cli(['lint-commits', '-C', fx.messy, '--fail-on', 'none'])).code, 0);
  const j = JSON.parse((await cli(['lint-commits', '-C', fx.messy, '--json'])).stdout);
  assert.ok(j.findings.length > 5);
});

test('config file is read and flags override it', async () => {
  const dir = copyRepo(fx.conventional);
  writeFileSync(join(dir, 'wakebook.config.json'), JSON.stringify({ posts: { hashtags: ['opensource', 'cli'] }, project: { name: 'Acme' } }));
  const r = await cli(['post', '--channel', 'bluesky', '-C', dir]);
  assert.match(r.stdout, /^Acme 2\.0\.0 is out/);
  assert.match(r.stdout, /#opensource #cli/);
  writeFileSync(join(dir, 'wakebook.config.json'), '{ not json');
  assert.equal((await cli(['changelog', '-C', dir])).code, 2);
});

test('init writes config and voice files once', async () => {
  const dir = copyRepo(fx.conventional);
  const a = await cli(['init', '-C', dir]);
  assert.match(a.stdout, /Created wakebook\.config\.json and \.wakebook\/voice\.md/);
  const cfg = JSON.parse(readFileSync(join(dir, 'wakebook.config.json'), 'utf8'));
  assert.equal(cfg.project.name, 'acme-cli');
  const b = await cli(['init', '-C', dir]);
  assert.match(b.stdout, /Nothing to do/);
});
