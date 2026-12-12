import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lintPost, xLength, blueskyLength, wordCount, failsAt, splitThread, hashtags } from '../src/lint-post.js';
import { defaults, bannedPhrases } from '../src/config.js';

const config = defaults();
const banned = bannedPhrases(config);
const lint = (text, channel, thread = false) => lintPost(text, { channel, config, banned, thread });
const rules = (r) => r.findings.map((f) => f.rule);

test('X counts links as 23 and emoji as 2', () => {
  assert.equal(xLength('hi https://github.com/aijacob/wakebook/releases/tag/v1.0.0'), 3 + 23);
  assert.equal(xLength('ok 🚀'), 3 + 2);
  assert.equal(xLength('see github.com/aijacob'), 4 + 23);
  assert.equal(xLength('日本'), 4);
});

test('Bluesky counts graphemes', () => {
  assert.equal(blueskyLength('👍🏽ok'), 3);
});

test('em dash and banned phrases are errors', () => {
  const r = lint('We are excited to announce v2 \u2014 a game-changer. https://x.dev', 'x');
  assert.ok(rules(r).includes('em-dash'));
  assert.equal(r.findings.filter((f) => f.rule === 'banned-phrase').length, 2);
  assert.ok(failsAt(r.findings, 'error'));
});

test('banned phrases match whole words only', () => {
  const r = lint('A seamlessness test that unleashed nothing', 'x');
  assert.ok(!rules(r).includes('banned-phrase'));
});

test('hashtags over the limit and emoji walls', () => {
  const r = lint('Release 🚀🚀🚀 #a #b #c #d', 'x');
  assert.ok(rules(r).includes('hashtags'));
  assert.ok(rules(r).includes('emoji-wall'));
  assert.deepEqual(hashtags('#one and #two, not a#three or #4'), ['#one', '#two']);
});

test('X over 280 is an error', () => {
  const r = lint('a'.repeat(281), 'x');
  assert.ok(rules(r).includes('post-length'));
});

test('X threads check each post and the post count', () => {
  const posts = Array.from({ length: 6 }, (_, i) => `post ${i}`).join('\n---\n');
  const r = lint(posts, 'x', true);
  assert.ok(rules(r).includes('thread-length'));
  const long = `short\n---\n${'b'.repeat(300)}`;
  const r2 = lint(long, 'x', true);
  const f = r2.findings.find((x) => x.rule === 'post-length');
  assert.equal(f && f.post, 2);
  assert.deepEqual(splitThread('a\n---\nb'), ['a', 'b']);
});

test('LinkedIn word range, links, bullets and hook', () => {
  const words = (n) => Array.from({ length: n }, () => 'word').join(' ');
  const good = `wakebook 1.0 is out.\n\n${words(125)}\n\n- one\n- two\n- three\n\nhttps://github.com/aijacob/wakebook`;
  const r = lint(good, 'linkedin');
  assert.deepEqual(rules(r), []);
  assert.ok(wordCount(good) >= 120);
  const short = lint('Short post. https://a.dev', 'linkedin');
  assert.ok(rules(short).includes('linkedin-words'));
  assert.ok(rules(short).includes('change-count'));
  const twoLinks = lint(`${good} https://b.dev`, 'linkedin');
  assert.ok(rules(twoLinks).includes('link-count'));
  const hook = lint(`${'x'.repeat(160)}\n\n${good}`, 'linkedin');
  assert.ok(rules(hook).includes('hook-line'));
});

test('placeholders are errors', () => {
  assert.ok(rules(lint('TODO write this {{version}}', 'x')).includes('placeholder'));
});

test('fail-on levels', () => {
  const warn = [{ severity: 'warn' }];
  assert.equal(failsAt(warn, 'error'), false);
  assert.equal(failsAt(warn, 'warn'), true);
  assert.equal(failsAt(warn, 'none'), false);
});

test('file names are not links', () => {
  const r = lint('Adds a schema for wakebook.config.json and package.json. https://github.com/aijacob/wakebook', 'x');
  assert.equal(r.stats.links, 1);
});
