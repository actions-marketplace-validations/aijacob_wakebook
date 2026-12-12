// Noise filtering. Each dropped commit keeps a reason so the JSON output and
// the agent skill can show what was left out and why.
import { isWhitespaceOnly } from './git.js';
import { fileCategory, parseConventional } from './classify.js';
import { VAGUE_SUBJECT } from './text.js';

export const DEFAULT_BOTS = [
  'dependabot', 'renovate', 'github-actions', 'greenkeeper', 'snyk-bot', 'semantic-release-bot',
  'release-please', 'allcontributors', 'imgbot', 'pre-commit-ci', 'mergify', 'copilot-swe-agent',
];

/**
 * @typedef {object} FilterOptions
 * @property {boolean} merges
 * @property {boolean} reverts
 * @property {boolean} bots
 * @property {boolean} formatting
 * @property {boolean} lockfiles
 * @property {boolean} releases
 * @property {boolean} empty
 * @property {boolean} vague
 */

/** @type {FilterOptions} */
export const DEFAULT_FILTERS = {
  merges: true,
  reverts: true,
  bots: true,
  formatting: true,
  lockfiles: true,
  releases: true,
  empty: true,
  vague: true,
};

/**
 * @param {{ authorName: string, authorEmail: string }} c
 * @param {string[]} bots
 */
export function isBot(c, bots) {
  const who = `${c.authorName} ${c.authorEmail}`.toLowerCase();
  if (/\[bot\]/.test(who)) return true;
  return bots.some((b) => who.includes(b.toLowerCase()));
}

const RELEASE_SUBJECT = /^(?:chore(?:\([^)]*\))?:\s*)?(?:release|version|bump version|prepare release|publish)?\s*v?\d+\.\d+\.\d+(?:-[\w.]+)?\s*$|^(?:chore(?:\([^)]*\))?:\s*)?release(?:\s+v?\d+\.\d+\.\d+\S*)?$|^chore\(release\):/i;

/** @param {string} subject */
export function isReleaseCommit(subject) {
  return RELEASE_SUBJECT.test(subject.replace(/\s*\(#\d+\)\s*$/, '').trim());
}

const FORMAT_HINT = /\b(format(ting|ted)?|prettier|whitespace|indent(ation)?|lint(ing)?(\s+fix(es)?)?|eslint\s+--fix|style)\b/i;

/**
 * Find revert commits and the commit each one reverts.
 * @param {{ hash: string, subject: string, body: string }} c
 * @returns {string|null} reverted hash, or null when this is not a revert.
 */
export function revertedHash(c) {
  if (!/^Revert\s+"/.test(c.subject) && !/^revert(\([^)]*\))?!?:/i.test(c.subject)) return null;
  const m = /This reverts commit ([0-9a-f]{7,40})/i.exec(c.body || '');
  return m ? m[1] : null;
}

/**
 * Split commits into kept and dropped.
 * @template {{ hash: string, short: string, parents: string[], authorName: string, authorEmail: string, subject: string, body: string, files: {path:string}[] }} T
 * @param {T[]} commits
 * @param {{ cwd: string, filters: FilterOptions, bots: string[] }} opts
 * @returns {{ kept: T[], dropped: { hash: string, short: string, subject: string, reason: string }[] }}
 */
export function filterNoise(commits, { cwd, filters, bots }) {
  /** @type {Map<string, string>} */
  const dropReason = new Map();

  // Revert pairs that cancel out inside the range. Handles revert-of-revert by
  // walking oldest to newest and toggling.
  if (filters.reverts) {
    const byPrefix = (/** @type {string} */ h) => commits.find((c) => c.hash.startsWith(h) || h.startsWith(c.hash));
    /** @type {Map<string, string>} revert hash -> hash it cancelled */
    const cancelled = new Map();
    const oldestFirst = [...commits].reverse();
    for (const c of oldestFirst) {
      const target = revertedHash(c);
      if (!target) continue;
      const original = byPrefix(target);
      if (!original) continue; // reverts something outside the range: keep it
      if (cancelled.has(original.hash)) {
        // Revert of a revert: the first change is back, both reverts go.
        const first = /** @type {string} */ (cancelled.get(original.hash));
        dropReason.delete(first);
        dropReason.set(c.hash, 'revert-pair');
        continue;
      }
      dropReason.set(original.hash, 'reverted-in-range');
      dropReason.set(c.hash, 'revert-pair');
      cancelled.set(c.hash, original.hash);
    }
  }

  for (const c of commits) {
    if (dropReason.has(c.hash)) continue;
    if (filters.merges && c.parents.length > 1) { dropReason.set(c.hash, 'merge'); continue; }
    if (filters.bots && isBot(c, bots)) { dropReason.set(c.hash, 'bot-author'); continue; }
    if (filters.releases && isReleaseCommit(c.subject)) { dropReason.set(c.hash, 'release-commit'); continue; }
    const cat = fileCategory(c.files);
    if (filters.empty && cat === 'empty' && c.parents.length <= 1) { dropReason.set(c.hash, 'empty'); continue; }
    if (filters.lockfiles && cat === 'lockfile') { dropReason.set(c.hash, 'lockfile-only'); continue; }
    if (filters.vague && VAGUE_SUBJECT.test(c.subject.trim()) && !(c.body || '').trim()) { dropReason.set(c.hash, 'vague-message'); continue; }
    if (filters.formatting) {
      const conv = parseConventional(c.subject);
      if (conv && conv.type === 'style') { dropReason.set(c.hash, 'formatting-only'); continue; }
      // Only check the diff for commits whose message hints at formatting, so
      // long histories do not pay for one extra git call per commit.
      if (FORMAT_HINT.test(c.subject) && cat !== 'empty' && isWhitespaceOnly(c.hash, cwd)) {
        dropReason.set(c.hash, 'formatting-only');
        continue;
      }
    }
  }

  const kept = commits.filter((c) => !dropReason.has(c.hash));
  const dropped = commits
    .filter((c) => dropReason.has(c.hash))
    .map((c) => ({ hash: c.hash, short: c.short, subject: c.subject, reason: /** @type {string} */ (dropReason.get(c.hash)) }));
  return { kept, dropped };
}
