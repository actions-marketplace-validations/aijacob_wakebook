import { parseArgs } from 'node:util';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline/promises';
import { analyze } from './analyze.js';
import { loadConfig, withOverrides, bannedPhrases, ConfigError, CONFIG_FILE } from './config.js';
import { renderSection, sectionMeta, mergeChangelog } from './changelog.js';
import { renderRelease, releaseTitle } from './release.js';
import * as posts from './posts.js';
import { lintPost, failsAt, splitThread, CHANNELS } from './lint-post.js';
import { lintCommits } from './lint-commits.js';
import { bumpFiles } from './bump.js';
import { readCommits, isRepo, repoRoot, GitError } from './git.js';
import { resolveRange } from './range.js';
import { resolveToken, createClient, upsertDraftRelease, GitHubError } from './github.js';
import { SECTIONS } from './classify.js';
import { palette, colorEnabled, indent, findingLines, findingsMarkdown } from './report.js';

const here = dirname(fileURLToPath(import.meta.url));
export const VERSION = JSON.parse(readFileSync(join(here, '..', 'package.json'), 'utf8')).version;

const HELP = `wakebook ${VERSION}
Turn git history into a CHANGELOG, release notes and launch posts.

Usage
  wakebook [command] [options]

Commands
  (none)            Preview everything: version, changelog, release notes, posts
  changelog         Print the new CHANGELOG section (--write updates the file)
  version           Suggest the next version (--bump writes it to manifests)
  release           Print release notes (--draft creates a GitHub draft release)
  post              Print a launch post (--channel linkedin|x|bluesky|readme)
  lint-commits      Check commits against Conventional Commits
  lint-post <file>  Check a post you wrote (use - for stdin)
  init              Write wakebook.config.json and .wakebook/voice.md

Range
  --from <ref>      Start ref, exclusive (default: last version tag)
  --to <ref>        End ref, inclusive (default: HEAD)
  --since <date>    Only commits after this date, e.g. 2026-11-01
  --path <dir>      Only commits that touch this directory (monorepos)
  --tag-prefix <p>  Version tag prefix, e.g. v or my-pkg@

Output
  --json            Machine-readable output
  --md              Markdown output
  --no-color        Plain text
  --fail-on <lvl>   error (default), warn, info or none
  -C, --cwd <dir>   Run as if started in <dir>

Command options
  --write           changelog: update CHANGELOG.md in place
  --release-as <v>  changelog/release: write the section as version <v>
  --bump            version: write the suggested version to manifest files
  --draft           release: create or update a GitHub draft release
  --yes             release --draft: skip the confirmation prompt
  --channel <c>     post/lint-post: linkedin, x, bluesky or readme
  --thread          post/lint-post: x or bluesky thread (posts split by ---)
  --token <t>       GitHub token (default: GITHUB_TOKEN or GH_TOKEN)
  --no-github       Do not call the GitHub API even when a token is set
  --config <file>   Config file (default: ${CONFIG_FILE})

Exit codes
  0 clean, 1 lint findings at or above --fail-on, 2 tool error
`;

const OPTIONS = /** @type {const} */ ({
  from: { type: 'string' },
  to: { type: 'string' },
  since: { type: 'string' },
  path: { type: 'string' },
  'tag-prefix': { type: 'string' },
  json: { type: 'boolean' },
  md: { type: 'boolean' },
  'no-color': { type: 'boolean' },
  'fail-on': { type: 'string' },
  cwd: { type: 'string', short: 'C' },
  write: { type: 'boolean' },
  'release-as': { type: 'string' },
  bump: { type: 'boolean' },
  draft: { type: 'boolean' },
  yes: { type: 'boolean', short: 'y' },
  channel: { type: 'string' },
  thread: { type: 'boolean' },
  token: { type: 'string' },
  'no-github': { type: 'boolean' },
  config: { type: 'string' },
  file: { type: 'string' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
});

class UsageError extends Error {}

/**
 * @typedef {object} IO
 * @property {(s: string) => void} out
 * @property {(s: string) => void} err
 * @property {() => Promise<string>} readStdin
 * @property {(q: string) => Promise<boolean>} confirm
 * @property {boolean} isTTY
 * @property {typeof fetch} [fetchImpl]
 */

/** @returns {IO} */
function defaultIO() {
  return {
    out: (s) => process.stdout.write(s.endsWith('\n') ? s : `${s}\n`),
    err: (s) => process.stderr.write(s.endsWith('\n') ? s : `${s}\n`),
    readStdin: async () => {
      const chunks = [];
      for await (const chunk of process.stdin) chunks.push(chunk);
      return Buffer.concat(chunks).toString('utf8');
    },
    confirm: async (q) => {
      const rl = createInterface({ input: process.stdin, output: process.stderr });
      const answer = await rl.question(`${q} [y/N] `);
      rl.close();
      return /^y(es)?$/i.test(answer.trim());
    },
    isTTY: Boolean(process.stdin.isTTY),
  };
}

/**
 * Run the CLI. Returns the exit code instead of exiting, so tests can call it.
 * @param {string[]} argv
 * @param {Partial<IO>} [ioOverrides]
 * @returns {Promise<number>}
 */
export async function main(argv, ioOverrides = {}) {
  const io = { ...defaultIO(), ...ioOverrides };
  /** @type {ReturnType<typeof parseArgs<{ options: typeof OPTIONS, allowPositionals: true, strict: true }>>} */
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true });
  } catch (err) {
    io.err(`wakebook: ${/** @type {Error} */ (err).message}\nRun wakebook --help for usage.`);
    return 2;
  }
  const { values: flags, positionals } = parsed;
  if (flags.help) { io.out(HELP); return 0; }
  if (flags.version) { io.out(VERSION); return 0; }

  const command = positionals[0] || 'preview';
  try {
    switch (command) {
      case 'preview': return await cmdPreview(flags, io);
      case 'changelog': return await cmdChangelog(flags, io);
      case 'version': case 'next': return await cmdVersion(flags, io);
      case 'release': return await cmdRelease(flags, io);
      case 'post': return await cmdPost(flags, io);
      case 'lint-commits': return await cmdLintCommits(flags, io);
      case 'lint-post': return await cmdLintPost(flags, positionals.slice(1), io);
      case 'init': return cmdInit(flags, io);
      case 'help': io.out(HELP); return 0;
      default:
        throw new UsageError(`unknown command "${command}"`);
    }
  } catch (err) {
    const e = /** @type {Error} */ (err);
    if (e instanceof UsageError || e instanceof GitError || e instanceof ConfigError || e instanceof GitHubError) {
      io.err(`wakebook: ${e.message}`);
      return 2;
    }
    io.err(`wakebook: unexpected error: ${e.stack || e.message}`);
    return 2;
  }
}

/** @typedef {Record<string, string|boolean|undefined>} Flags */

/** @param {Flags} flags */
function setup(flags) {
  const cwd = resolve(/** @type {string} */ (flags.cwd || process.cwd()));
  if (!isRepo(cwd)) throw new GitError(`not a git repository: ${cwd}`);
  const root = repoRoot(cwd);
  const { config: base } = loadConfig({ root, file: /** @type {string|undefined} */ (flags.config) || null });
  /** @type {any} */
  const over = {};
  if (flags['tag-prefix'] !== undefined) over.tagPrefix = flags['tag-prefix'];
  if (flags.path !== undefined) over.path = String(flags.path).replace(/\\/g, '/');
  if (flags['fail-on'] !== undefined) {
    if (!['error', 'warn', 'info', 'none'].includes(String(flags['fail-on']))) throw new UsageError('--fail-on must be error, warn, info or none');
    over.lint = { failOn: flags['fail-on'] };
  }
  const config = withOverrides(base, over);
  const c = palette(colorEnabled({ noColor: Boolean(flags['no-color']) }));
  return { cwd, root, config, c };
}

/** @param {Flags} flags @param {ReturnType<typeof setup>} s @param {IO} io */
async function run(flags, s, io) {
  return analyze({
    cwd: s.root,
    config: s.config,
    from: /** @type {string|undefined} */ (flags.from) || null,
    to: /** @type {string|undefined} */ (flags.to) || null,
    since: /** @type {string|undefined} */ (flags.since) || null,
    token: /** @type {string|undefined} */ (flags.token) || null,
    useGithub: !flags['no-github'],
    fetchImpl: io.fetchImpl,
  });
}

/** @param {string} root @param {string|null} sub */
function readPkg(root, sub) {
  for (const p of sub ? [join(root, sub, 'package.json'), join(root, 'package.json')] : [join(root, 'package.json')]) {
    if (existsSync(p)) {
      try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; }
    }
  }
  return null;
}

/**
 * Everything in one object: the --json shape documented in the README.
 * @param {import('./analyze.js').Analysis} a @param {import('./config.js').Config} config
 * @param {Record<string, unknown>} extra
 */
function toJson(a, config, extra = {}) {
  const strip = (/** @type {import('./analyze.js').Entry} */ e) => ({
    hash: e.hash, short: e.short, date: e.date, author: e.authorName, handle: e.handle, subject: e.subject,
    section: e.section, type: e.type, scope: e.scope, breaking: e.breaking, breakingNote: e.breakingNote,
    description: e.description, body: e.body, pr: e.pr, url: e.url, confidence: e.confidence, source: e.source,
    reasons: e.reasons, needsReview: e.needsReview, files: e.files, size: e.size,
  });
  /** @type {Record<string, unknown>} */
  const sections = {};
  for (const s of SECTIONS) sections[s] = (a.sections[s] || []).map((e) => e.hash);
  return {
    tool: 'wakebook',
    toolVersion: VERSION,
    repo: a.repo,
    range: { from: a.range.from, to: a.range.to, since: a.range.since, path: config.path, mode: a.range.mode, fromTag: a.range.fromTag, toTag: a.range.toTag, commits: a.total },
    version: a.version,
    counts: { total: a.total, kept: a.entries.length, visible: a.visible.length, dropped: a.dropped.length, needsReview: a.visible.filter((e) => e.needsReview).length },
    entries: a.visible.map(strip),
    hidden: a.entries.filter((e) => e.section === null).map(strip),
    sections,
    dropped: a.dropped,
    contributors: a.contributors,
    compare: a.compare,
    github: a.github,
    warnings: a.warnings,
    ...extra,
  };
}

/** @param {Flags} flags @param {IO} io */
async function cmdPreview(flags, io) {
  const s = setup(flags);
  const a = await run(flags, s, io);
  const cfgOpts = { showHashes: s.config.changelog.showHashes, linkPRs: s.config.changelog.linkPRs };
  const meta = sectionMeta(a, { releaseAs: /** @type {string|undefined} */ (flags['release-as']) || null, unreleasedTitle: s.config.changelog.unreleasedTitle });
  const section = renderSection(a, meta, cfgOpts);
  const notes = renderRelease(a, s.config);
  const ctx = posts.postContext(a, s.config, readPkg(s.root, s.config.path));
  const banned = bannedPhrases(s.config);
  const postSet = {
    linkedin: posts.linkedin(a, ctx),
    x: posts.x(a, ctx, s.config),
    bluesky: posts.bluesky(a, ctx, s.config),
    readme: posts.readme(a, ctx),
  };
  /** @type {Record<string, { text: string, findings: import('./lint-post.js').Finding[], stats: Record<string, number> }>} */
  const postResults = {};
  for (const [ch, text] of Object.entries(postSet)) {
    postResults[ch] = { text, ...lintPost(text, { channel: ch, config: s.config, banned }) };
  }
  if (flags.json) {
    io.out(JSON.stringify(toJson(a, s.config, { changelog: section, release: notes, posts: postResults, context: ctx }), null, 2));
    return 0;
  }
  if (flags.md) {
    const md = [
      `# wakebook preview: ${ctx.name} ${a.version.next || ''}`.trim(),
      '',
      `Next version: **${a.version.next || 'none'}** (${a.version.bump}: ${a.version.reason})`,
      '',
      '## Changelog section',
      '',
      section,
      '',
      '## Release notes',
      '',
      notes,
      ...Object.entries(postResults).flatMap(([ch, r]) => ['', `## Post: ${ch}`, '', '```text', r.text, '```', '', findingsMarkdown(r.findings)]),
    ];
    io.out(md.join('\n'));
    return 0;
  }
  const { c } = s;
  const out = [];
  out.push(header(a, s, c));
  out.push('');
  out.push(c.bold('Changelog') + c.dim('  (wakebook changelog --write)'));
  out.push(indent(section));
  const review = a.visible.filter((e) => e.needsReview);
  if (review.length) {
    out.push('', c.bold(c.yellow(`Needs review (${review.length} low-confidence)`)));
    for (const e of review.slice(0, 12)) out.push(`  ${c.dim(e.short)} ${e.subject.slice(0, 70)} ${c.dim('->')} ${e.section} ${c.dim(`[${e.reasons.join(', ')}]`)}`);
    if (review.length > 12) out.push(c.dim(`  and ${review.length - 12} more (see --json)`));
  }
  if (a.dropped.length) out.push('', `${c.bold('Dropped')} ${c.dim(droppedSummary(a.dropped))}`);
  out.push('', c.bold('Release notes') + c.dim('  (wakebook release)'));
  out.push(indent(notes.trim()));
  for (const ch of ['linkedin', 'x']) {
    const r = postResults[ch];
    out.push('', `${c.bold(`Post: ${ch}`)} ${c.dim(statsLine(ch, r.stats))}  ${r.findings.length ? '' : c.green('clean')}`);
    out.push(indent(r.text, '  │ ', true));
    for (const l of findingLines(r.findings, c)) out.push(`  ${l}`);
  }
  if (a.warnings.length) {
    out.push('');
    for (const w of a.warnings) out.push(`${c.yellow('note')} ${w}`);
  }
  io.out(out.join('\n'));
  return 0;
}

/** @param {string} ch @param {Record<string, number>} st */
function statsLine(ch, st) {
  if (ch === 'linkedin') return `${st.words} words, ${st.links} link, ${st.hashtags} hashtags`;
  if (ch === 'x') return `${st.chars}/280`;
  if (ch === 'bluesky') return `${st.chars}/300`;
  return `${st.words} words`;
}

/** @param {{ reason: string }[]} dropped */
function droppedSummary(dropped) {
  /** @type {Record<string, number>} */
  const by = {};
  for (const d of dropped) by[d.reason] = (by[d.reason] || 0) + 1;
  return Object.entries(by).map(([k, v]) => `${v} ${k}`).join(', ');
}

/** @param {import('./analyze.js').Analysis} a @param {ReturnType<typeof setup>} s @param {ReturnType<typeof palette>} c */
function header(a, s, c) {
  const repo = a.repo && a.repo.owner ? `${a.repo.owner}/${a.repo.name}` : s.root;
  const range = a.range.mode === 'since' ? `since ${a.range.since}` : a.range.range || 'HEAD';
  const lines = [
    `${c.bold('wakebook')} ${c.dim(VERSION)}  ${repo}`,
    `${c.dim('range   ')} ${range} ${c.dim(`(${a.total} commits, ${a.entries.length} kept, ${a.visible.length} in changelog)`)}`,
    `${c.dim('version ')} ${a.version.current || c.dim('none')} ${c.dim('->')} ${c.bold(c.green(a.version.next || 'no release'))} ${c.dim(`(${a.version.bump}: ${a.version.reason})`)}`,
  ];
  if (a.github.used) lines.push(`${c.dim('github  ')} ${a.github.pulls} pull requests matched`);
  return lines.join('\n');
}

/** @param {Flags} flags @param {IO} io */
async function cmdChangelog(flags, io) {
  const s = setup(flags);
  const a = await run(flags, s, io);
  const meta = sectionMeta(a, { releaseAs: /** @type {string|undefined} */ (flags['release-as']) || null, unreleasedTitle: s.config.changelog.unreleasedTitle });
  const section = renderSection(a, meta, { showHashes: s.config.changelog.showHashes, linkPRs: s.config.changelog.linkPRs });
  const file = join(s.root, /** @type {string} */ (flags.file || s.config.changelog.file));
  const existing = existsSync(file) ? readFileSync(file, 'utf8') : null;
  const merged = mergeChangelog(existing, section, { key: meta.key, link: meta.link, unreleasedLink: meta.unreleasedLink, unreleasedTitle: s.config.changelog.unreleasedTitle });
  if (flags.write) writeFileSync(file, merged);
  if (flags.json) {
    io.out(JSON.stringify(toJson(a, s.config, { changelog: section, file, written: Boolean(flags.write) }), null, 2));
    return 0;
  }
  io.out(section);
  if (meta.link) io.out(`\n[${meta.key}]: ${meta.link}`);
  if (flags.write) io.err(`wakebook: updated ${file}`);
  else io.err('wakebook: preview only; add --write to update the file');
  return 0;
}

/** @param {Flags} flags @param {IO} io */
async function cmdVersion(flags, io) {
  const s = setup(flags);
  const a = await run(flags, s, io);
  /** @type {{ file: string, from: string|null, to: string }[]} */
  let bumped = [];
  if (flags.bump) {
    if (!a.version.next) throw new UsageError('nothing to release, so there is no version to bump to');
    bumped = bumpFiles(s.config.path ? join(s.root, s.config.path) : s.root, s.config.version.bumpFiles, a.version.next);
  }
  if (flags.json) {
    io.out(JSON.stringify({ ...a.version, bumped }, null, 2));
    return 0;
  }
  io.out(a.version.next || 'none');
  io.err(`wakebook: ${a.version.current || 'no previous version'} -> ${a.version.next || 'no release'} (${a.version.bump}: ${a.version.reason})`);
  for (const b of bumped) io.err(`wakebook: ${b.file} ${b.from} -> ${b.to}`);
  if (flags.bump && !bumped.length) io.err('wakebook: no manifest files with a version field were found');
  return 0;
}

/** @param {Flags} flags @param {IO} io */
async function cmdRelease(flags, io) {
  const s = setup(flags);
  const a = await run(flags, s, io);
  if (flags['release-as']) {
    a.version.next = /** @type {string} */ (flags['release-as']);
    a.version.tag = `${a.version.prefix}${a.version.next}`;
  }
  const notes = renderRelease(a, s.config);
  const title = releaseTitle(a);
  /** @type {{ action: string, url: string|null }|null} */
  let draft = null;
  if (flags.draft) {
    const token = resolveToken({ token: /** @type {string|undefined} */ (flags.token) || null });
    if (!token) throw new UsageError('--draft needs a GitHub token (--token, GITHUB_TOKEN or GH_TOKEN)');
    if (!a.repo || a.repo.host !== 'github' || !a.repo.owner || !a.repo.name) throw new UsageError('--draft needs a GitHub origin remote or "repo" in the config');
    if (!a.version.tag) throw new UsageError('no version to release');
    if (!flags.yes) {
      if (!io.isTTY) throw new UsageError('refusing to create a draft release without --yes in a non-interactive shell');
      const ok = await io.confirm(`Create or update a draft release ${title} on ${a.repo.owner}/${a.repo.name}? It will not be published.`);
      if (!ok) { io.err('wakebook: cancelled'); return 0; }
    }
    const client = createClient({ token, owner: a.repo.owner, name: a.repo.name, fetchImpl: io.fetchImpl });
    draft = await upsertDraftRelease(client, { tag: a.version.tag, name: title, body: notes });
  }
  if (flags.json) {
    io.out(JSON.stringify(toJson(a, s.config, { release: notes, title, draft }), null, 2));
    return 0;
  }
  io.out(flags.md ? `# ${title}\n\n${notes}` : notes);
  if (draft) {
    if (draft.action === 'skipped-published') io.err(`wakebook: ${title} is already published; left it alone`);
    else io.err(`wakebook: draft release ${draft.action}${draft.url ? `: ${draft.url}` : ''}`);
  }
  return 0;
}

/** @param {Flags} flags @param {IO} io */
async function cmdPost(flags, io) {
  const channel = String(flags.channel || '');
  if (!CHANNELS.includes(channel)) throw new UsageError(`--channel must be one of: ${CHANNELS.join(', ')}`);
  if (flags.thread && channel !== 'x' && channel !== 'bluesky') throw new UsageError('--thread works with --channel x or bluesky');
  const s = setup(flags);
  const a = await run(flags, s, io);
  const ctx = posts.postContext(a, s.config, readPkg(s.root, s.config.path));
  let text;
  if (flags.thread) text = posts.thread(a, ctx, s.config, /** @type {'x'|'bluesky'} */ (channel)).join('\n---\n');
  else if (channel === 'linkedin') text = posts.linkedin(a, ctx);
  else if (channel === 'x') text = posts.x(a, ctx, s.config);
  else if (channel === 'bluesky') text = posts.bluesky(a, ctx, s.config);
  else text = posts.readme(a, ctx);
  const res = lintPost(text, { channel, config: s.config, banned: bannedPhrases(s.config), thread: Boolean(flags.thread) });
  const fail = failsAt(res.findings, s.config.lint.failOn);
  if (flags.json) {
    io.out(JSON.stringify({ channel, thread: Boolean(flags.thread), text, posts: flags.thread ? splitThread(text) : [text], ...res, context: ctx }, null, 2));
    return fail ? 1 : 0;
  }
  io.out(text);
  if (res.findings.length) {
    io.err('');
    for (const l of findingLines(res.findings, s.c)) io.err(l);
  }
  return fail ? 1 : 0;
}

/** @param {Flags} flags @param {IO} io */
async function cmdLintCommits(flags, io) {
  const s = setup(flags);
  const range = resolveRange({
    cwd: s.root,
    from: /** @type {string|undefined} */ (flags.from) || null,
    to: /** @type {string|undefined} */ (flags.to) || null,
    since: /** @type {string|undefined} */ (flags.since) || null,
    tagPrefix: s.config.tagPrefix,
  });
  const commits = readCommits({ cwd: s.root, range: range.range, since: range.since, path: s.config.path });
  const res = lintCommits(commits, s.config);
  const fail = failsAt(res.findings, s.config.lint.failOn);
  if (flags.json) {
    io.out(JSON.stringify({ range: range.range, ...res }, null, 2));
    return fail ? 1 : 0;
  }
  if (flags.md) {
    io.out(lintCommitsMarkdown(res, range.range));
    return fail ? 1 : 0;
  }
  const { c } = s;
  const lines = [`${c.bold('wakebook lint-commits')} ${c.dim(`${range.range || 'HEAD'}: ${res.checked} checked, ${res.skipped} skipped`)}`];
  /** @type {Map<string, typeof res.findings>} */
  const byCommit = new Map();
  for (const f of res.findings) {
    if (!byCommit.has(f.hash)) byCommit.set(f.hash, []);
    /** @type {typeof res.findings} */ (byCommit.get(f.hash)).push(f);
  }
  for (const list of byCommit.values()) {
    lines.push('', `${c.dim(list[0].short)} ${list[0].subject}`);
    for (const l of findingLines(list, c)) lines.push(`  ${l}`);
    const sug = list.find((f) => f.suggestion);
    if (sug) lines.push(`  ${c.green('try')}   ${sug.suggestion}`);
  }
  if (!res.findings.length) lines.push(c.green('All commits follow Conventional Commits.'));
  io.out(lines.join('\n'));
  return fail ? 1 : 0;
}

/**
 * @param {ReturnType<typeof lintCommits>} res @param {string|null} range
 */
export function lintCommitsMarkdown(res, range) {
  const lines = [`### Commit lint`, '', `${res.checked} commits checked in \`${range || 'HEAD'}\`.`, ''];
  if (!res.findings.length) {
    lines.push('All commits follow Conventional Commits.');
    return lines.join('\n');
  }
  lines.push('| Commit | Severity | Rule | Message | Suggestion |', '| --- | --- | --- | --- | --- |');
  for (const f of res.findings) {
    const esc = (/** @type {string} */ t) => t.replace(/\|/g, '\\|');
    lines.push(`| \`${f.short}\` | ${f.severity} | \`${f.rule}\` | ${esc(f.message)} | ${f.suggestion ? `\`${esc(f.suggestion)}\`` : ''} |`);
  }
  return lines.join('\n');
}

/** @param {Flags} flags @param {string[]} args @param {IO} io */
async function cmdLintPost(flags, args, io) {
  const channel = String(flags.channel || '');
  if (!CHANNELS.includes(channel)) throw new UsageError(`--channel must be one of: ${CHANNELS.join(', ')}`);
  const src = args[0];
  if (!src) throw new UsageError('lint-post needs a file path, or - to read stdin');
  let text;
  if (src === '-') text = await io.readStdin();
  else {
    // A relative path is looked up from where you ran the command, then from -C.
    const candidates = [resolve(process.cwd(), src), resolve(/** @type {string} */ (flags.cwd || process.cwd()), src)];
    const found = candidates.find((p) => existsSync(p));
    if (!found) throw new UsageError(`file not found: ${src}`);
    text = readFileSync(found, 'utf8');
  }
  // Config is optional here: lint-post also works outside a repo.
  const cwd = resolve(/** @type {string} */ (flags.cwd || process.cwd()));
  const root = isRepo(cwd) ? repoRoot(cwd) : cwd;
  let { config } = loadConfig({ root, file: /** @type {string|undefined} */ (flags.config) || null });
  if (flags['fail-on'] !== undefined) config = withOverrides(config, { lint: { failOn: flags['fail-on'] } });
  const res = lintPost(text, { channel, config, banned: bannedPhrases(config), thread: Boolean(flags.thread) });
  const fail = failsAt(res.findings, config.lint.failOn);
  if (flags.json) {
    io.out(JSON.stringify({ channel, thread: Boolean(flags.thread), ...res }, null, 2));
    return fail ? 1 : 0;
  }
  const c = palette(colorEnabled({ noColor: Boolean(flags['no-color']) }));
  if (flags.md) io.out(findingsMarkdown(res.findings));
  else if (!res.findings.length) io.out(`${c.green('clean')} ${c.dim(statsLine(channel, res.stats))}`);
  else io.out([c.dim(statsLine(channel, res.stats)), ...findingLines(res.findings, c)].join('\n'));
  return fail ? 1 : 0;
}

/** @param {Flags} flags @param {IO} io */
function cmdInit(flags, io) {
  const cwd = resolve(/** @type {string} */ (flags.cwd || process.cwd()));
  const root = isRepo(cwd) ? repoRoot(cwd) : cwd;
  const pkg = readPkg(root, null);
  const cfgPath = join(root, CONFIG_FILE);
  const created = [];
  if (!existsSync(cfgPath)) {
    const cfg = {
      $schema: 'https://raw.githubusercontent.com/aijacob/wakebook/main/schema/wakebook.config.schema.json',
      project: { name: (pkg && pkg.name) || null, description: (pkg && pkg.description) || null },
      tagPrefix: 'v',
      posts: { hashtags: [], link: null },
    };
    writeFileSync(cfgPath, `${JSON.stringify(cfg, null, 2)}\n`);
    created.push(CONFIG_FILE);
  }
  const voicePath = join(root, '.wakebook', 'voice.md');
  if (!existsSync(voicePath)) {
    mkdirSync(dirname(voicePath), { recursive: true });
    writeFileSync(voicePath, VOICE_TEMPLATE);
    created.push('.wakebook/voice.md');
  }
  io.out(created.length ? `Created ${created.join(' and ')}.` : 'Nothing to do: both files already exist.');
  return 0;
}

const VOICE_TEMPLATE = `# Voice

Notes the wakebook agent skill reads before it writes launch posts.

## Tone

- Plain and specific. Say what changed and who it helps.
- First person, short sentences.
- No hype words. No em dashes.

## Example posts

Paste 2 or 3 posts you wrote yourself below. The skill copies their rhythm,
not their content.

### Example 1

(paste a post here)

### Example 2

(paste a post here)
`;
