import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRemote, compareUrl, handleFromEmail, createClient, upsertDraftRelease, upsertComment, fetchPulls } from '../src/github.js';
import { fakeFetch, fixtures, config } from './helpers.js';
import { analyze } from '../src/analyze.js';

test('parses remotes in every common form', () => {
  for (const url of ['git@github.com:aijacob/wakebook.git', 'https://github.com/aijacob/wakebook', 'https://github.com/aijacob/wakebook.git', 'ssh://git@github.com/aijacob/wakebook.git', 'aijacob/wakebook']) {
    const r = parseRemote(url);
    assert.equal(r && r.url, 'https://github.com/aijacob/wakebook', url);
  }
  const gl = parseRemote('git@gitlab.com:group/sub/proj.git');
  assert.equal(gl && gl.host, 'gitlab');
  assert.equal(compareUrl(gl, 'v1', 'v2'), 'https://gitlab.com/group/sub/proj/-/compare/v1...v2');
  assert.equal(parseRemote(null), null);
});

test('handles from noreply emails', () => {
  assert.equal(handleFromEmail('4242+devpatel@users.noreply.github.com'), 'devpatel');
  assert.equal(handleFromEmail('devpatel@users.noreply.github.com'), 'devpatel');
  assert.equal(handleFromEmail('dev@example.com'), null);
});

test('draft release: creates, updates a draft, never touches a published release', async () => {
  let releases = [];
  const { impl, calls } = fakeFetch({
    'GET /releases?per_page=100': () => ({ json: releases }),
    'POST /releases': ({ body }) => ({ status: 201, json: { id: 9, html_url: 'u', ...body } }),
    'PATCH /releases/9': ({ body }) => ({ json: { id: 9, html_url: 'u', ...body } }),
  });
  const client = createClient({ token: 't', owner: 'a', name: 'b', fetchImpl: impl });
  assert.equal((await upsertDraftRelease(client, { tag: 'v1.0.0', name: 'v1.0.0', body: 'x' })).action, 'created');
  releases = [{ id: 9, tag_name: 'v1.0.0', draft: true, html_url: 'u' }];
  assert.equal((await upsertDraftRelease(client, { tag: 'v1.0.0', name: 'v1.0.0', body: 'y' })).action, 'updated');
  releases = [{ id: 9, tag_name: 'v1.0.0', draft: false, html_url: 'u' }];
  assert.equal((await upsertDraftRelease(client, { tag: 'v1.0.0', name: 'v1.0.0', body: 'z' })).action, 'skipped-published');
  for (const c of calls.filter((x) => x.method !== 'GET')) assert.equal(c.body.draft, true);
  assert.equal(calls.filter((x) => x.method !== 'GET').length, 2);
});

test('PR comment is edited in place instead of stacking', async () => {
  let comments = [];
  const { impl, calls } = fakeFetch({
    'GET /issues/5/comments?per_page=100': () => ({ json: comments }),
    'POST /issues/5/comments': ({ body }) => ({ status: 201, json: { id: 1, body: body.body } }),
    'PATCH /issues/comments/1': ({ body }) => ({ json: { id: 1, body: body.body } }),
  });
  const client = createClient({ token: 't', owner: 'a', name: 'b', fetchImpl: impl });
  assert.equal(await upsertComment(client, 5, '<!-- m -->', 'first'), 'created');
  comments = [{ id: 1, body: '<!-- m -->\nfirst' }, { id: 2, body: 'someone else' }];
  assert.equal(await upsertComment(client, 5, '<!-- m -->', 'second'), 'updated');
  assert.equal(calls.filter((c) => c.method === 'POST').length, 1);
});

test('PR data: labels and titles flow into classification', async () => {
  const fx = fixtures();
  const { impl } = fakeFetch({
    'GET /pulls/7': () => ({ json: { number: 7, title: 'Add a streaming parser', body: 'Parses large files in chunks.', labels: [{ name: 'enhancement' }], user: { login: 'devpatel' }, html_url: 'https://github.com/acme/messy/pull/7' } }),
    'GET /commits/*': () => ({ json: [] }),
  });
  const a = await analyze({ cwd: fx.messy, config: config(), token: 't', fetchImpl: impl });
  assert.equal(a.github.used, true);
  const e = a.visible.find((x) => x.prNumber === 7);
  assert.equal(e && e.description, 'Add a streaming parser');
  assert.equal(e && e.section, 'Added');
  assert.equal(e && e.confidence, 'high');
  assert.equal(e && e.handle, 'devpatel');
});

test('GitHub errors become a warning, not a crash', async () => {
  const fx = fixtures();
  const { impl } = fakeFetch({ 'GET /pulls/*': () => ({ status: 401, json: { message: 'Bad credentials' } }) });
  const a = await analyze({ cwd: fx.messy, config: config(), token: 't', fetchImpl: impl });
  assert.equal(a.github.used, false);
  assert.ok(a.warnings.some((w) => /Bad credentials/.test(w)));
});

test('fetchPulls respects the lookup cap', async () => {
  const { impl, calls } = fakeFetch({ 'GET /pulls/*': () => ({ json: { number: 1, title: 't', labels: [] } }) });
  const client = createClient({ token: 't', owner: 'a', name: 'b', fetchImpl: impl });
  await fetchPulls(client, [1, 2, 3, 4, 5], [], { maxLookups: 2 });
  assert.equal(calls.length, 2);
});
