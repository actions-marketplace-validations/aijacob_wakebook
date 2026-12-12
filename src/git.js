// Thin wrappers around the git binary. Every call uses execFileSync with an
// argument array, so nothing goes through a shell and paths with spaces work
// the same on Windows, macOS and Linux.
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export class GitError extends Error {
  /** @param {string} message @param {string} [stderr] */
  constructor(message, stderr = '') {
    super(message);
    this.name = 'GitError';
    this.stderr = stderr;
  }
}

/**
 * Run git and return stdout as a string.
 * @param {string[]} args
 * @param {{ cwd: string, allowFail?: boolean }} opts
 * @returns {string}
 */
export function git(args, { cwd, allowFail = false }) {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      maxBuffer: 512 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' },
    });
  } catch (err) {
    if (allowFail) return '';
    const e = /** @type {any} */ (err);
    const stderr = e.stderr ? String(e.stderr).trim() : '';
    throw new GitError(`git ${args.join(' ')} failed${stderr ? `: ${stderr}` : ''}`, stderr);
  }
}

/** @param {string} cwd */
export function isRepo(cwd) {
  return git(['rev-parse', '--is-inside-work-tree'], { cwd, allowFail: true }).trim() === 'true';
}

/** @param {string} cwd */
export function repoRoot(cwd) {
  return git(['rev-parse', '--show-toplevel'], { cwd }).trim();
}

/** @param {string} ref @param {string} cwd */
export function refExists(ref, cwd) {
  return git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { cwd, allowFail: true }).trim() !== '';
}

/**
 * Nearest tag reachable from ref, or null.
 * @param {string} ref @param {string} cwd @param {string} match glob passed to --match
 */
export function nearestTag(ref, cwd, match) {
  const out = git(['describe', '--tags', '--abbrev=0', '--match', match, ref], { cwd, allowFail: true }).trim();
  return out || null;
}

/**
 * Tag that points exactly at ref, or null. When several match, the highest
 * version-sorted one wins.
 * @param {string} ref @param {string} cwd @param {string} match
 */
export function exactTag(ref, cwd, match) {
  const out = git(['tag', '--points-at', ref, '--list', match, '--sort=-v:refname'], { cwd, allowFail: true })
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  return out[0] || null;
}

/** @param {string} cwd */
export function originUrl(cwd) {
  return git(['remote', 'get-url', 'origin'], { cwd, allowFail: true }).trim() || null;
}

/**
 * Whitespace-insensitive numstat for one commit. Returns true when the commit
 * changes nothing once whitespace is ignored.
 * @param {string} hash @param {string} cwd
 */
export function isWhitespaceOnly(hash, cwd) {
  const out = git(['show', '-w', '--numstat', '--format=', '--no-renames', hash], { cwd, allowFail: true });
  const lines = out.split(/\r?\n/).filter(Boolean);
  if (lines.length === 0) return true;
  return lines.every((line) => /^0\t0\t/.test(line));
}

/**
 * Commits that a merge brought in: reachable from the second parent and not
 * the first.
 * @param {string} mergeHash @param {string} cwd
 */
export function mergedCommits(mergeHash, cwd) {
  return git(['rev-list', `${mergeHash}^1..${mergeHash}^2`], { cwd, allowFail: true })
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

const RS = '\x1e';
const US = '\x1f';

/**
 * @typedef {object} FileStat
 * @property {string} path
 * @property {number|null} added
 * @property {number|null} deleted
 */

/**
 * @typedef {object} RawCommit
 * @property {string} hash
 * @property {string} short
 * @property {string[]} parents
 * @property {string} authorName
 * @property {string} authorEmail
 * @property {string} date
 * @property {string} subject
 * @property {string} body
 * @property {FileStat[]} files
 */

/**
 * Read commits for a revision range, newest first.
 * @param {{ cwd: string, range: string|null, since?: string|null, path?: string|null }} opts
 * @returns {RawCommit[]}
 */
export function readCommits({ cwd, range, since = null, path = null }) {
  const args = [
    'log',
    // %x1e and %x1f are expanded by git, so no control characters go through
    // the command line (safer on Windows).
    '--format=%x1e%H%x1f%P%x1f%an%x1f%ae%x1f%aI%x1f%s%x1f%b%x1f',
    '--numstat',
    '--no-renames',
    '--no-color',
  ];
  if (since) args.push(`--since=${since}`);
  if (range) args.push(range);
  else args.push('HEAD');
  if (path) args.push('--', path);
  const out = git(args, { cwd });
  return parseLog(out);
}

/**
 * Parse the output of readCommits' git log format. Exported for tests.
 * @param {string} out
 * @returns {RawCommit[]}
 */
export function parseLog(out) {
  /** @type {RawCommit[]} */
  const commits = [];
  for (const record of out.split(RS)) {
    if (!record.trim()) continue;
    const parts = record.split(US);
    if (parts.length < 8) continue;
    const [hash, parents, authorName, authorEmail, date, subject, body, rest] = parts;
    /** @type {FileStat[]} */
    const files = [];
    for (const line of (rest || '').split(/\r?\n/)) {
      const m = /^(-|\d+)\t(-|\d+)\t(.+)$/.exec(line);
      if (!m) continue;
      files.push({
        path: m[3],
        added: m[1] === '-' ? null : Number(m[1]),
        deleted: m[2] === '-' ? null : Number(m[2]),
      });
    }
    commits.push({
      hash: hash.trim(),
      short: hash.trim().slice(0, 7),
      parents: parents.trim() ? parents.trim().split(' ') : [],
      authorName,
      authorEmail,
      date,
      subject: subject.trim(),
      body: body.replace(/\r\n/g, '\n').trim(),
      files,
    });
  }
  return commits;
}

/**
 * True when the module at importMetaUrl is the script node was started with.
 * Compares resolved paths, case-insensitively on Windows, so mixed slashes or
 * drive letter case from a runner do not matter.
 * @param {string} importMetaUrl
 */
export function isMain(importMetaUrl) {
  if (!process.argv[1]) return false;
  const a = resolve(fileURLToPath(importMetaUrl));
  const b = resolve(process.argv[1]);
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}
