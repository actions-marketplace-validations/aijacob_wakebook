import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixtures, config } from './helpers.js';
import { analyze } from '../src/analyze.js';
import { withOverrides } from '../src/config.js';

const fx = fixtures();
const run = (dir, extra = {}, over = {}) => analyze({ cwd: dir, config: withOverrides(config(), over), useGithub: false, ...extra });
const descs = (a, section) => a.sections[section].map((e) => e.description);

test('conventional: range starts at the last tag', async () => {
  const a = await run(fx.conventional);
  assert.equal(a.range.fromTag, 'v1.0.0');
  assert.equal(a.range.mode, 'tag');
  assert.equal(a.total, 9);
});

test('conventional: sections, breaking change and next major', async () => {
  const a = await run(fx.conventional);
  assert.deepEqual(descs(a, 'Added'), ['Require tokens from env only', 'Add --dry-run flag']);
  assert.deepEqual(descs(a, 'Fixed'), ['Retry on HTTP 429']);
  assert.deepEqual(descs(a, 'Security'), ['Escape file names in shell output']);
  assert.deepEqual(descs(a, 'Deprecated'), ['Old config key "bucketName"']);
  assert.deepEqual(descs(a, 'Changed'), ['Skip node_modules while walking']);
  assert.equal(a.sections.Added[0].breaking, true);
  assert.equal(a.sections.Added[0].breakingNote, 'The --token flag is gone. Set ACME_TOKEN instead.');
  assert.equal(a.version.next, '2.0.0');
  assert.equal(a.version.bump, 'major');
  assert.equal(a.version.tag, 'v2.0.0');
});

test('conventional: squash PR numbers become links, trailers are gone', async () => {
  const a = await run(fx.conventional);
  const dry = a.visible.find((e) => e.description === 'Add --dry-run flag');
  assert.equal(dry && dry.pr && dry.pr.number, 12);
  assert.equal(dry && dry.pr && dry.pr.url, 'https://github.com/acme/conventional/pull/12');
  const retry = a.visible.find((e) => e.description === 'Retry on HTTP 429');
  assert.equal(retry && retry.body, 'The server asks clients to slow down. We now wait and retry.');
  const auth = a.visible.find((e) => e.scope === 'auth');
  assert.doesNotMatch(auth ? auth.body : '', /Generated with/);
});

test('conventional: chores, tests and CI are hidden but kept in the JSON', async () => {
  const a = await run(fx.conventional);
  const hidden = a.entries.filter((e) => e.section === null).map((e) => e.type).sort();
  assert.deepEqual(hidden, ['chore', 'ci', 'test']);
});

test('conventional: whole history with --from at the root', async () => {
  const a = await run(fx.conventional, { since: '2020-01-01' });
  assert.equal(a.range.mode, 'since');
  assert.equal(a.total, 12);
  assert.equal(a.version.bump, 'initial');
});

test('conventional: explicit --from/--to refs', async () => {
  const a = await run(fx.conventional, { from: 'v1.0.0', to: 'HEAD~3' });
  assert.equal(a.range.range, 'v1.0.0..HEAD~3');
  assert.equal(a.total, 6);
});

test('messy: noise filters drop merges, revert pairs, formatting, lockfile and vague commits (wip, misc, review fixups)', async () => {
  const a = await run(fx.messy);
  const reasons = a.dropped.map((d) => d.reason).sort();
  assert.deepEqual(reasons, ['formatting-only', 'lockfile-only', 'merge', 'revert-pair', 'reverted-in-range', 'vague-message', 'vague-message', 'vague-message']);
  assert.ok(!a.visible.some((e) => /cache backend/.test(e.description)));
});

test('messy: heuristics classify plain-English subjects', async () => {
  const a = await run(fx.messy);
  assert.deepEqual(descs(a, 'Added'), ['Add retry option to the HTTP client']);
  assert.deepEqual(descs(a, 'Fixed'), ['Fix crash when config file is missing']);
  assert.deepEqual(descs(a, 'Removed'), ['Remove deprecated sync API']);
  assert.ok(descs(a, 'Changed').includes('Improve error messages for invalid JSON'));
  assert.equal(a.version.current, '1.1.0');
  assert.equal(a.version.next, '1.2.0');
  assert.equal(a.version.tag, '1.2.0', 'keeps the repo\'s unprefixed tag style');
});

test('messy: commits from a merged PR collapse into one entry titled from the merge commit', async () => {
  const a = await run(fx.messy);
  const pr = a.visible.filter((e) => e.prNumber === 7);
  assert.equal(pr.length, 1);
  assert.equal(pr[0].description, 'Streaming parser');
  assert.equal(pr[0].needsReview, true);
});

test('messy: docs, tests and dependency bumps are classified by files', async () => {
  const a = await run(fx.messy);
  const byDesc = (d) => a.entries.find((e) => e.description.startsWith(d));
  assert.equal(byDesc('Update README').type, 'docs');
  assert.equal(byDesc('Tests for the parser').type, 'test');
  assert.equal(byDesc('Bump lodash').type, 'deps');
});

test('bot-heavy: bots are dropped and never credited', async () => {
  const a = await run(fx.botHeavy);
  assert.equal(a.dropped.filter((d) => d.reason === 'bot-author').length, 6);
  assert.deepEqual(a.contributors.map((c) => c.handle || c.name).sort(), ['Mira Okafor', 'devpatel']);
  assert.equal(a.version.next, '0.3.1', '0.x feature bumps the patch');
});

test('bot-heavy: bot filtering can be turned off', async () => {
  const a = await run(fx.botHeavy, {}, { filters: { bots: false } });
  assert.equal(a.dropped.filter((d) => d.reason === 'bot-author').length, 0);
});

test('monorepo: --path and a package tag prefix', async () => {
  const alpha = await run(fx.monorepo, {}, { path: 'packages/alpha', tagPrefix: 'alpha@' });
  assert.equal(alpha.range.fromTag, 'alpha@1.0.0');
  assert.deepEqual(alpha.visible.map((e) => e.description), ['Handle BOM in input', 'Add parse()']);
  assert.equal(alpha.version.tag, 'alpha@1.1.0');
  const beta = await run(fx.monorepo, {}, { path: 'packages/beta', tagPrefix: 'beta@' });
  assert.equal(beta.range.fromTag, 'beta@2.1.0');
  assert.equal(beta.visible.length, 0);
  assert.equal(beta.version.bump, 'none');
});

test('monorepo: releasing an existing tag uses the tag before it', async () => {
  const a = await run(fx.monorepo, { to: 'beta@2.1.0' }, { path: 'packages/beta', tagPrefix: 'beta@' });
  assert.equal(a.range.fromTag, 'beta@2.0.0');
  assert.equal(a.range.toTag, 'beta@2.1.0');
  assert.equal(a.version.next, '2.1.0');
  assert.equal(a.version.released, true);
  assert.deepEqual(a.visible.map((e) => e.description), ['Add colors', 'Trim output']);
});
