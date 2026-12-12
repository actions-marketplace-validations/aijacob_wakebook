import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { fixtures, fakeFetch } from './helpers.js';
import { runAction, COMMENT_MARKER } from '../action/run.js';

const fx = fixtures();

function envFor(repo, extra = {}) {
  const tmp = mkdtempSync(join(tmpdir(), 'wakebook-action-'));
  const files = { summary: join(tmp, 'summary.md'), output: join(tmp, 'output.txt'), event: join(tmp, 'event.json') };
  writeFileSync(files.summary, '');
  writeFileSync(files.output, '');
  return {
    files,
    env: {
      GITHUB_WORKSPACE: repo,
      GITHUB_REPOSITORY: 'acme/conventional',
      GITHUB_STEP_SUMMARY: files.summary,
      GITHUB_OUTPUT: files.output,
      GITHUB_EVENT_PATH: files.event,
      RUNNER_TEMP: tmp,
      INPUT_GITHUB_TOKEN: 't',
      ...extra,
    },
  };
}

test('tag push writes notes into a draft release', async () => {
  const tag = 'v1.0.0';
  const { env, files } = envFor(fx.conventional, { GITHUB_EVENT_NAME: 'push', GITHUB_REF: `refs/tags/${tag}` });
  writeFileSync(files.event, '{}');
  const { impl, calls } = fakeFetch({
    'GET /pulls/*': () => ({ status: 404 }),
    'GET /commits/*': () => ({ json: [] }),
    'GET /releases?per_page=100': () => ({ json: [] }),
    'POST /releases': () => ({ status: 201, json: { id: 3, html_url: 'https://github.com/acme/conventional/releases/tag/v1.0.0' } }),
  });
  const logs = [];
  const r = await runAction({ env, fetchImpl: impl, log: (s) => logs.push(s) });
  assert.equal(r.mode, 'release');
  assert.equal(r.exitCode, 0);
  const post = calls.find((c) => c.method === 'POST');
  assert.equal(post && post.body.draft, true);
  assert.equal(post && post.body.tag_name, 'v1.0.0');
  assert.match(post ? post.body.body : '', /Initial command line interface/);
  assert.match(readFileSync(files.output, 'utf8'), /version<<wakebook_\w+\n1\.0\.0\n/);
  assert.match(readFileSync(files.summary, 'utf8'), /## v1\.0\.0/);
});

test('pull request lint updates a single comment and fails on errors', async () => {
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: fx.messy, encoding: 'utf8' }).trim();
  const base = execFileSync('git', ['rev-parse', '1.1.0'], { cwd: fx.messy, encoding: 'utf8' }).trim();
  const { env, files } = envFor(fx.messy, { GITHUB_EVENT_NAME: 'pull_request', GITHUB_REF: 'refs/pull/9/merge', GITHUB_REPOSITORY: 'acme/messy', INPUT_LINT_COMMITS: 'true' });
  writeFileSync(files.event, JSON.stringify({ pull_request: { number: 9, base: { sha: base }, head: { sha: head } } }));
  let comments = [];
  const { impl, calls } = fakeFetch({
    'GET /issues/9/comments?per_page=100': () => ({ json: comments }),
    'POST /issues/9/comments': ({ body }) => { comments = [{ id: 77, body: body.body }]; return { status: 201, json: comments[0] }; },
    'PATCH /issues/comments/77': ({ body }) => ({ json: { id: 77, body: body.body } }),
  });
  const logs = [];
  const r1 = await runAction({ env, fetchImpl: impl, log: (s) => logs.push(s) });
  assert.equal(r1.mode, 'lint-commits');
  assert.equal(r1.exitCode, 1);
  assert.ok(logs.some((l) => l.startsWith('::error title=wakebook conventional-format::')));
  const r2 = await runAction({ env, fetchImpl: impl, log: () => {} });
  assert.equal(r2.exitCode, 1);
  assert.equal(calls.filter((c) => c.method === 'POST').length, 1);
  assert.equal(calls.filter((c) => c.method === 'PATCH').length, 1);
  assert.ok(comments[0].body.startsWith(COMMENT_MARKER));
});

test('pull request without lint-commits falls back to a preview', async () => {
  const { env, files } = envFor(fx.conventional, { GITHUB_EVENT_NAME: 'pull_request', INPUT_GITHUB_TOKEN: '' });
  writeFileSync(files.event, '{}');
  const r = await runAction({ env, fetchImpl: fakeFetch({}).impl, log: () => {} });
  assert.equal(r.mode, 'preview');
  assert.match(readFileSync(files.summary, 'utf8'), /## \[Unreleased\]/);
});
