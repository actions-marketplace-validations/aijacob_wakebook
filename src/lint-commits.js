// Conventional Commits lint with a suggested fix for each failing subject.
import { parseConventional, classify } from './classify.js';
import { isBot } from './filter.js';
import { imperative, VAGUE_SUBJECT, VERB_BASE } from './text.js';

// Only flag a capitalized first word when it is a common verb, so proper nouns
// ("Claude Code plugin", "GitHub API") do not trigger subject-case.
const COMMON_VERBS = new Set([...Object.keys(VERB_BASE), ...Object.values(VERB_BASE), 'set', 'show', 'read', 'write', 'run', 'check', 'keep', 'skip', 'allow', 'avoid', 'bump', 'drop', 'expose', 'merge', 'revert', 'return', 'try', 'start', 'stop', 'print', 'log', 'warn', 'throw', 'pass', 'ignore', 'parse', 'load', 'save', 'build', 'test', 'tidy', 'simplify', 'extract', 'split', 'join', 'wrap', 'limit', 'cap', 'speed']);


/** Strings a type could be a typo of. @param {string} a @param {string} b */
function distance(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j += 1) dp[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

/** @param {string} s */
function toImperative(s) {
  const words = imperative(s.trim()).split(/\s+/);
  if (words[0] && /^[A-Z][a-z]+$/.test(words[0])) words[0] = words[0].toLowerCase();
  return words.join(' ').replace(/[.]+$/, '');
}

/** Map classifier types onto conventional types for suggestions. @param {string} t */
function suggestType(t) {
  return { change: 'feat', deps: 'chore(deps)', security: 'fix' }[/** @type {'change'} */ (t)] || t;
}

/**
 * @typedef {object} CommitFinding
 * @property {string} hash
 * @property {string} short
 * @property {string} subject
 * @property {string} rule
 * @property {'error'|'warn'|'info'} severity
 * @property {string} message
 * @property {string|null} suggestion
 */

/**
 * @param {{ hash: string, short: string, subject: string, body: string, parents: string[], authorName: string, authorEmail: string, files: { path: string }[] }[]} commits
 * @param {import('./config.js').Config} config
 * @returns {{ findings: CommitFinding[], checked: number, skipped: number }}
 */
export function lintCommits(commits, config) {
  /** @type {CommitFinding[]} */
  const findings = [];
  let checked = 0;
  let skipped = 0;
  const types = config.lint.types;
  for (const c of commits) {
    const subject = c.subject;
    if (c.parents.length > 1 || /^Merge (pull request|branch|remote-tracking)/.test(subject) || /^Revert "/.test(subject) || isBot(c, config.bots)) {
      skipped += 1;
      continue;
    }
    checked += 1;
    const add = (/** @type {string} */ rule, /** @type {'error'|'warn'|'info'} */ severity, /** @type {string} */ message, /** @type {string|null} */ suggestion = null) =>
      findings.push({ hash: c.hash, short: c.short, subject, rule, severity, message, suggestion });

    if (/^(fixup|squash|amend)! /.test(subject)) {
      add('fixup-commit', 'warn', 'fixup or squash commit; squash it before merging');
      continue;
    }
    const conv = parseConventional(subject);
    if (!conv && VAGUE_SUBJECT.test(subject.trim())) {
      add('conventional-format', 'error', 'subject is not "type(scope): description" and does not say what changed; describe the change');
      continue;
    }
    if (!conv) {
      const cls = classify(c);
      const type = suggestType(cls.type);
      let desc = toImperative(subject);
      // "fix: fix crash" reads better as "fix: crash".
      const first = desc.split(/\s+/)[0];
      if (['fix', 'remove', 'deprecate'].includes(type) && first === type && desc.split(/\s+/).length > 2) desc = desc.slice(first.length).trim();
      add('conventional-format', 'error', 'subject is not "type(scope): description"', `${type}: ${desc}`);
      continue;
    }
    if (!subject.trim().replace(/^[^:]+:\s*/, '')) {
      add('subject-empty', 'error', 'description is empty');
      continue;
    }
    if (!types.includes(conv.type)) {
      const nearest = [...types].sort((a, b) => distance(conv.type, a) - distance(conv.type, b))[0];
      add('type-enum', 'error', `type "${conv.type}" is not one of: ${types.join(', ')}`, subject.replace(/^[a-zA-Z][\w-]*/, nearest));
    } else if (/[A-Z]/.test(subject.split(/[(:!]/)[0])) {
      add('type-case', 'warn', 'type should be lowercase', subject.replace(/^[a-zA-Z][\w-]*/, (t) => t.toLowerCase()));
    }
    if (config.lint.scopes.length && conv.scope && !config.lint.scopes.includes(conv.scope)) {
      add('scope-enum', 'error', `scope "${conv.scope}" is not one of: ${config.lint.scopes.join(', ')}`);
    }
    if (/^[A-Z][a-z]/.test(conv.description) && COMMON_VERBS.has(conv.description.split(/\s+/)[0].toLowerCase())) {
      add('subject-case', 'warn', 'description should start with a lowercase letter', subject.replace(conv.description, conv.description[0].toLowerCase() + conv.description.slice(1)));
    }
    if (/\.$/.test(conv.description)) {
      add('subject-full-stop', 'warn', 'description ends with a full stop', subject.replace(/\.+$/, ''));
    }
    if (subject.length > config.lint.headerHardLength) {
      add('header-length', 'error', `header is ${subject.length} characters; the limit is ${config.lint.headerHardLength}`);
    } else if (subject.length > config.lint.headerMaxLength) {
      add('header-length', 'warn', `header is ${subject.length} characters; keep it under ${config.lint.headerMaxLength}`);
    }
  }
  return { findings, checked, skipped };
}
