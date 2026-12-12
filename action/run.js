// GitHub Action entry point. Runs with the Node on the runner's PATH, no
// dependencies. On a tag push it writes release notes into a draft release
// (never publishes). On a pull request it can lint commit messages and keep
// one PR comment up to date.
import { appendFileSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { analyze } from '../src/analyze.js';
import { loadConfig, withOverrides } from '../src/config.js';
import { renderRelease, releaseTitle } from '../src/release.js';
import { renderSection, sectionMeta } from '../src/changelog.js';
import { readCommits, repoRoot } from '../src/git.js';
import { resolveRange } from '../src/range.js';
import { lintCommits } from '../src/lint-commits.js';
import { failsAt } from '../src/lint-post.js';
import { createClient, upsertDraftRelease, upsertComment, parseRemote } from '../src/github.js';
import { lintCommitsMarkdown } from '../src/cli.js';

export const COMMENT_MARKER = '<!-- wakebook:lint-commits -->';

/**
 * @param {Record<string, string|undefined>} env @param {string} name @param {string} [fallback]
 */
function input(env, name, fallback = '') {
  const v = env[`INPUT_${name.toUpperCase().replace(/[- ]/g, '_')}`];
  return v === undefined || v === '' ? fallback : v.trim();
}

/** @param {string} v */
const truthy = (v) => /^(true|1|yes|on)$/i.test(v);

/**
 * @param {{ env?: Record<string, string|undefined>, fetchImpl?: typeof fetch, log?: (s: string) => void }} [opts]
 * @returns {Promise<{ mode: string, exitCode: number, outputs: Record<string, string> }>}
 */
export async function runAction({ env = process.env, fetchImpl = globalThis.fetch, log = (s) => process.stdout.write(`${s}\n`) } = {}) {
  /** @type {Record<string, string>} */
  const outputs = {};
  const workspace = env.GITHUB_WORKSPACE || process.cwd();
  const root = repoRoot(workspace);
  const token = input(env, 'github-token') || env.GITHUB_TOKEN || '';
  const event = env.GITHUB_EVENT_NAME || '';
  const ref = env.GITHUB_REF || '';
  let mode = input(env, 'mode', 'auto');
  if (mode === 'auto') {
    if (event === 'push' && ref.startsWith('refs/tags/')) mode = 'release';
    else if ((event === 'pull_request' || event === 'pull_request_target') && truthy(input(env, 'lint-commits', 'false'))) mode = 'lint-commits';
    else mode = 'preview';
  }

  let { config } = loadConfig({ root, file: input(env, 'config') || null });
  /** @type {any} */
  const over = {};
  if (input(env, 'tag-prefix')) over.tagPrefix = input(env, 'tag-prefix');
  if (input(env, 'path')) over.path = input(env, 'path');
  if (input(env, 'fail-on')) over.lint = { failOn: input(env, 'fail-on') };
  if (env.GITHUB_REPOSITORY && !config.repo) over.repo = env.GITHUB_REPOSITORY;
  config = withOverrides(config, over);
  const repo = parseRemote(config.repo);

  const summary = (/** @type {string} */ md) => { if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${md}\n`); };
  const setOutputs = () => {
    if (!env.GITHUB_OUTPUT) return;
    for (const [k, v] of Object.entries(outputs)) {
      const delim = `wakebook_${Math.random().toString(36).slice(2)}`;
      appendFileSync(env.GITHUB_OUTPUT, `${k}<<${delim}\n${v}\n${delim}\n`);
    }
  };

  if (mode === 'lint-commits') {
    const payload = env.GITHUB_EVENT_PATH ? JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8')) : {};
    const pr = payload.pull_request || {};
    const from = input(env, 'from') || (pr.base && pr.base.sha) || null;
    const to = input(env, 'to') || (pr.head && pr.head.sha) || 'HEAD';
    const range = resolveRange({ cwd: root, from, to, tagPrefix: config.tagPrefix });
    const commits = readCommits({ cwd: root, range: range.range, path: config.path });
    const res = lintCommits(commits, config);
    const md = lintCommitsMarkdown(res, range.range);
    summary(md);
    for (const f of res.findings) {
      const level = f.severity === 'error' ? 'error' : f.severity === 'warn' ? 'warning' : 'notice';
      log(`::${level} title=wakebook ${f.rule}::${f.short} ${f.subject.replace(/[\r\n]/g, ' ')}: ${f.message}${f.suggestion ? ` (try: ${f.suggestion})` : ''}`);
    }
    if (truthy(input(env, 'comment', 'true')) && token && repo && repo.owner && repo.name && pr.number) {
      const client = createClient({ token, owner: repo.owner, name: repo.name, fetchImpl });
      const action = await upsertComment(client, pr.number, COMMENT_MARKER, md);
      log(`wakebook: PR comment ${action}`);
    }
    outputs.findings = String(res.findings.length);
    setOutputs();
    const fail = failsAt(res.findings, config.lint.failOn);
    return { mode, exitCode: fail ? 1 : 0, outputs };
  }

  if (mode === 'release') {
    const tag = input(env, 'to') || ref.replace(/^refs\/tags\//, '');
    const a = await analyze({ cwd: root, config, from: input(env, 'from') || null, to: tag, token, useGithub: Boolean(token), fetchImpl });
    const notes = renderRelease(a, config);
    const title = releaseTitle(a);
    const file = join(env.RUNNER_TEMP || tmpdir(), 'wakebook-release-notes.md');
    writeFileSync(file, notes);
    summary(`## ${title}\n\n${notes}`);
    outputs.version = a.version.next || '';
    outputs.bump = a.version.bump;
    outputs['notes-file'] = file;
    for (const w of a.warnings) log(`::notice title=wakebook::${w}`);
    if (truthy(input(env, 'draft-release', 'true'))) {
      if (!token) {
        log('::warning title=wakebook::no token, so the draft release was not written');
      } else if (!repo || !repo.owner || !repo.name) {
        log('::warning title=wakebook::could not tell which repository to write the draft release to');
      } else {
        const client = createClient({ token, owner: repo.owner, name: repo.name, fetchImpl });
        const r = await upsertDraftRelease(client, { tag, name: title, body: notes });
        if (r.action === 'skipped-published') log(`::notice title=wakebook::${tag} is already published; left it alone`);
        else log(`wakebook: draft release ${r.action}${r.url ? ` ${r.url}` : ''}`);
        outputs['release-url'] = r.url || '';
      }
    }
    setOutputs();
    return { mode, exitCode: 0, outputs };
  }

  // preview: changelog section into the job summary, nothing written anywhere else.
  const a = await analyze({ cwd: root, config, from: input(env, 'from') || null, to: input(env, 'to') || null, since: input(env, 'since') || null, token, useGithub: Boolean(token), fetchImpl });
  const meta = sectionMeta(a, { unreleasedTitle: config.changelog.unreleasedTitle });
  summary(renderSection(a, meta, { showHashes: config.changelog.showHashes, linkPRs: config.changelog.linkPRs }));
  outputs.version = a.version.next || '';
  outputs.bump = a.version.bump;
  setOutputs();
  return { mode, exitCode: 0, outputs };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  runAction().then(
    (r) => { process.exitCode = r.exitCode; },
    (err) => {
      process.stdout.write(`::error title=wakebook::${String(err && err.message ? err.message : err).replace(/\r?\n/g, ' ')}\n`);
      process.exitCode = 2;
    },
  );
}
