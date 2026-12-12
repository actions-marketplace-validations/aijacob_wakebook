import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, format, suggest, tagPrefixOf } from '../src/semver.js';

test('parses tags with prefixes', () => {
  assert.deepEqual(parse('v1.2.3'), { major: 1, minor: 2, patch: 3, pre: [] });
  assert.deepEqual(parse('pkg@0.4.0-beta.2'), { major: 0, minor: 4, patch: 0, pre: ['beta', '2'] });
  assert.equal(parse('latest'), null);
  assert.equal(format(/** @type {any} */ (parse('1.0.0-rc.1'))), '1.0.0-rc.1');
  assert.equal(tagPrefixOf('v1.0.0'), 'v');
  assert.equal(tagPrefixOf('my-pkg@1.0.0'), 'my-pkg@');
  assert.equal(tagPrefixOf('1.0.0'), '');
});

test('1.x: breaking is major, feature is minor, fix is patch', () => {
  assert.equal(suggest({ current: 'v1.4.2', breaking: true, features: true, changes: true }).next, '2.0.0');
  assert.equal(suggest({ current: 'v1.4.2', breaking: false, features: true, changes: true }).next, '1.5.0');
  assert.equal(suggest({ current: 'v1.4.2', breaking: false, features: false, changes: true }).next, '1.4.3');
});

test('0.x shifts down: breaking is minor, feature is patch', () => {
  const b = suggest({ current: '0.3.1', breaking: true, features: false, changes: true });
  assert.equal(b.next, '0.4.0');
  assert.equal(b.bump, 'minor');
  assert.equal(suggest({ current: '0.3.1', breaking: false, features: true, changes: true }).next, '0.3.2');
});

test('0.x with zeroMajor semver follows plain semver', () => {
  assert.equal(suggest({ current: '0.3.1', breaking: true, features: false, changes: true, zeroMajor: 'semver' }).next, '1.0.0');
  assert.equal(suggest({ current: '0.3.1', breaking: false, features: true, changes: true, zeroMajor: 'semver' }).next, '0.4.0');
});

test('never jumps from 0.x to 1.0.0 by default', () => {
  assert.equal(suggest({ current: '0.9.9', breaking: true, features: true, changes: true }).next, '0.10.0');
});

test('prereleases bump their counter', () => {
  assert.equal(suggest({ current: 'v2.0.0-beta.3', breaking: false, features: true, changes: true }).next, '2.0.0-beta.4');
  assert.equal(suggest({ current: 'v2.0.0-beta', breaking: false, features: true, changes: true }).next, '2.0.0-beta.1');
});

test('no previous tag is an initial release', () => {
  assert.equal(suggest({ current: null, breaking: false, features: true, changes: true }).next, '0.1.0');
  assert.equal(suggest({ current: null, breaking: false, features: true, changes: true, fallback: '1.2.0' }).next, '1.2.0');
  assert.equal(suggest({ current: null, breaking: false, features: true, changes: true, fallback: '0.0.0' }).next, '0.1.0');
});

test('nothing user-facing means no release', () => {
  const r = suggest({ current: 'v1.0.0', breaking: false, features: false, changes: false });
  assert.equal(r.next, null);
  assert.equal(r.bump, 'none');
});
