// Turns a revision range into classified changelog entries. Everything the
// renderers and the JSON output need comes from here.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { readCommits, mergedCommits, originUrl, repoRoot, isRepo, GitError } from './git.js';
import { resolveRange } from './range.js';
import { filterNoise, isBot } from './filter.js';
import { classify, sectionFor, splitBody, stripPrRef, prRefOf, SECTIONS } from './classify.js';
import { parseRemote, prUrl, commitUrl, compareUrl, handleFromEmail, resolveToken, createClient, fetchPulls } from './github.js';
import * as semver from './semver.js';
import { imperative, upperFirst } from './text.js';

/**
 * @typedef {object} Entry
 * @property {string} hash
 * @property {string} short
 * @property {string} date
 * @property {string} authorName
 * @property {string} authorEmail
 * @property {string|null} handle
 * @property {string} subject
 * @property {string|null} section
 * @property {string} type
 * @property {string|null} scope
 * @property {boolean} breaking
 * @property {string|null} breakingNote
 * @property {string} description
 * @property {string} body
 * @property {number|null} prNumber
 * @property {{ number: number, url: string|null, title: string|null, labels: string[], author: string|null }|null} pr
 * @property {string|null} url
 * @property {'high'|'medium'|'low'} confidence
 * @property {string} source
 * @property {string[]} reasons
 * @property {boolean} needsReview
 * @property {string[]} files
 * @property {number} size          Lines added plus deleted.
 */

/**
 * @typedef {object} Analysis
 * @property {string} root
 * @property {import('./github.js').RepoInfo|null} repo
 * @property {import('./range.js').ResolvedRange} range
 * @property {Entry[]} entries         Every kept commit, hidden types included.
 * @property {Entry[]} visible         Entries that appear in the changelog.
 * @property {Record<string, Entry[]>} sections
 * @property {{ hash: string, short: string, subject: string, reason: string }[]} dropped
 * @property {{ current: string|null, suggested: string|null, next: string|null, bump: string, reason: string, tag: string|null, released: boolean, prefix: string }} version
 * @property {{ name: string, handle: string|null, commits: number }[]} contributors
 * @property {{ used: boolean, error: string|null, pulls: number }} github
 * @property {string[]} warnings
 * @property {string|null} compare
 * @property {number} total
 */

/**
 * @param {{ cwd: string, config: import('./config.js').Config, from?: string|null, to?: string|null, since?: string|null,
 *   token?: string|null, useGithub?: boolean, fetchImpl?: typeof fetch }} opts
 * @returns {Promise<Analysis>}
 */
export async function analyze({ cwd, config, from = null, to = null, since = null, token = null, useGithub = true, fetchImpl }) {
  if (!isRepo(cwd)) throw new GitError(`not a git repository: ${cwd}`);
  const root = repoRoot(cwd);
  const repo = parseRemote(config.repo || originUrl(root));
  const range = resolveRange({ cwd: root, from, to, since, tagPrefix: config.tagPrefix });
  const raw = readCommits({ cwd: root, range: range.range, since: range.since, path: config.path });
  const warnings = [];

  // PR numbers known from history alone: squash "(#12)" and merge commits.
  /** @type {Map<string, number>} */
  const prBySha = new Map();
  const inRange = new Set(raw.map((c) => c.hash));
  /** @type {Map<number, string>} */
  const mergeTitles = new Map();
  let mergeBudget = 500;
  for (const c of raw) {
    const n = prRefOf(c.subject);
    if (n !== null) prBySha.set(c.hash, n);
    const merge = /^Merge pull request #(\d+)\b/.exec(c.subject) || /^Merge branch .* into .*\(#(\d+)\)/.exec(c.subject);
    if (merge) {
      // GitHub puts the PR title on the first body line of its merge commits.
      const title = (c.body || '').split('\n').find((l) => l.trim());
      if (title) mergeTitles.set(Number(merge[1]), title.trim());
    }
    if (merge && c.parents.length > 1 && mergeBudget-- > 0) {
      for (const h of mergedCommits(c.hash, root)) {
        if (inRange.has(h) && !prBySha.has(h)) prBySha.set(h, Number(merge[1]));
      }
    }
  }

  const { kept, dropped } = filterNoise(raw, { cwd: root, filters: config.filters, bots: config.bots });

  // Optional GitHub data.
  const gh = { used: false, error: /** @type {string|null} */ (null), pulls: 0 };
  /** @type {Map<number, import('./github.js').PullInfo>} */
  let pulls = new Map();
  const tok = useGithub ? resolveToken({ token }) : null;
  if (tok && repo && repo.host === 'github' && repo.owner && repo.name) {
    try {
      const client = createClient({ token: tok, owner: repo.owner, name: repo.name, fetchImpl });
      const numbers = kept.map((c) => prBySha.get(c.hash)).filter((n) => n !== undefined);
      const unmatched = kept.filter((c) => !prBySha.has(c.hash)).map((c) => c.hash);
      const res = await fetchPulls(client, /** @type {number[]} */ (numbers), unmatched.length <= config.github.maxLookups ? unmatched : [], { maxLookups: config.github.maxLookups });
      pulls = res.pulls;
      for (const [sha, n] of res.bySha) prBySha.set(sha, n);
      gh.used = true;
      gh.pulls = pulls.size;
    } catch (err) {
      gh.error = /** @type {Error} */ (err).message;
      warnings.push(`GitHub PR data skipped: ${gh.error}`);
    }
  }

  const visibleTypes = config.changelog.includeTypes;
  /** @type {Entry[]} */
  const entries = kept.map((c) => {
    const prNumber = prBySha.get(c.hash) ?? null;
    const fetched = prNumber !== null ? pulls.get(prNumber) || null : null;
    const p = fetched || (prNumber !== null && mergeTitles.has(prNumber)
      ? { number: prNumber, title: /** @type {string} */ (mergeTitles.get(prNumber)), body: '', labels: [], author: null, url: null }
      : null);
    const cls = classify(c, p ? { title: p.title, labels: p.labels } : null);
    const { text } = splitBody(c.body);
    const section = sectionFor(cls, visibleTypes);
    return {
      hash: c.hash,
      short: c.short,
      date: c.date,
      authorName: c.authorName,
      authorEmail: c.authorEmail,
      handle: (p && p.author) || handleFromEmail(c.authorEmail),
      subject: c.subject,
      section,
      type: cls.type,
      scope: cls.scope,
      breaking: cls.breaking,
      breakingNote: cls.breakingNote ? upperFirst(cls.breakingNote) : null,
      description: cleanDescription(stripPrRef(p && p.title && cls.source !== 'conventional' && cls.source !== 'pr-title' ? p.title : cls.description)),
      body: text,
      prNumber,
      pr: prNumber !== null ? { number: prNumber, url: (p && p.url) || prUrl(repo, prNumber), title: p ? p.title : null, labels: p ? p.labels : [], author: p ? p.author : null } : null,
      url: commitUrl(repo, c.hash),
      confidence: cls.confidence,
      source: cls.source,
      reasons: cls.reasons,
      needsReview: cls.confidence === 'low',
      files: c.files.map((f) => f.path),
      size: c.files.reduce((n, f) => n + (f.added || 0) + (f.deleted || 0), 0),
    };
  });

  // A PR merged as several commits shows up once, under its strongest entry.
  const visible = dedupeByPr(entries.filter((e) => e.section !== null));
  /** @type {Record<string, Entry[]>} */
  const sections = {};
  for (const s of SECTIONS) sections[s] = [];
  for (const e of visible) sections[/** @type {string} */ (e.section)].push(e);
  for (const s of SECTIONS) sections[s].sort((a, b) => Number(b.breaking) - Number(a.breaking));

  // Version.
  const prefix = semver.tagPrefixOf(range.fromTag) ?? semver.tagPrefixOf(range.toTag) ?? config.tagPrefix ?? 'v';
  const fallback = readPackageVersion(root, config.path);
  const s = semver.suggest({
    current: range.fromTag,
    breaking: visible.some((e) => e.breaking),
    features: visible.some((e) => e.type === 'feat'),
    changes: visible.length > 0,
    zeroMajor: config.version.zeroMajor,
    fallback: range.fromTag ? null : fallback,
  });
  const taggedVersion = range.toTag ? semver.parse(range.toTag) : null;
  const next = taggedVersion ? semver.format(taggedVersion) : s.next;
  if (taggedVersion && s.next && semver.format(taggedVersion) !== s.next) {
    warnings.push(`tag ${range.toTag} does not match the suggested ${s.bump} bump (${s.next})`);
  }
  const version = {
    current: s.current,
    suggested: s.next,
    next,
    bump: s.bump,
    reason: s.reason,
    tag: range.toTag || (next ? `${prefix}${next}` : null),
    released: Boolean(range.toTag),
    prefix,
  };

  const contributors = collectContributors(entries, config.bots);
  const lowCount = visible.filter((e) => e.needsReview).length;
  if (lowCount) warnings.push(`${lowCount} entr${lowCount === 1 ? 'y has' : 'ies have'} low-confidence classification (needsReview in --json)`);

  return {
    root,
    repo,
    range,
    entries,
    visible,
    sections,
    dropped,
    version,
    contributors,
    github: gh,
    warnings,
    compare: (range.fromTag || range.from) ? compareUrl(repo, range.fromTag || range.from, range.toTag || range.to) : (range.toTag ? compareUrl(repo, null, range.toTag) : null),
    total: raw.length,
  };
}

/** @param {string} d */
export function cleanDescription(d) {
  return upperFirst(imperative(d.trim().replace(/\s+/g, ' ').replace(/[.。]+$/, '')));
}

/** @param {Entry[]} list */
function dedupeByPr(list) {
  /** @type {Map<number, Entry>} */
  const best = new Map();
  const rank = (/** @type {Entry} */ e) => (e.breaking ? 100 : 0) + ({ feat: 50, fix: 40, security: 60, remove: 45, deprecate: 44, perf: 30 }[/** @type {'feat'} */ (e.type)] || 10) + ({ high: 3, medium: 2, low: 1 }[e.confidence]);
  /** @type {Entry[]} */
  const out = [];
  for (const e of list) {
    if (e.prNumber === null || e.source === 'conventional') { out.push(e); continue; }
    const cur = best.get(e.prNumber);
    if (!cur || rank(e) > rank(cur)) best.set(e.prNumber, e);
  }
  // Keep conventional commits as they are; collapse the rest per PR.
  const seen = new Set();
  for (const e of list) {
    if (e.prNumber === null || e.source === 'conventional') continue;
    const b = best.get(e.prNumber);
    if (b === e && !seen.has(e.prNumber)) { seen.add(e.prNumber); out.push(e); }
  }
  // Restore newest-first order.
  const order = new Map(list.map((e, i) => [e.hash, i]));
  return out.sort((a, b) => /** @type {number} */ (order.get(a.hash)) - /** @type {number} */ (order.get(b.hash)));
}

/**
 * @param {Entry[]} entries @param {string[]} bots
 * @returns {{ name: string, handle: string|null, commits: number }[]}
 */
function collectContributors(entries, bots) {
  /** @type {Map<string, { name: string, handle: string|null, commits: number }>} */
  const map = new Map();
  for (const e of entries) {
    if (isBot(e, bots)) continue;
    if (e.pr && e.pr.author && /\[bot\]$/i.test(e.pr.author)) continue;
    const handle = e.handle;
    const key = (handle || e.authorEmail || e.authorName).toLowerCase();
    const cur = map.get(key);
    if (cur) cur.commits += 1;
    else map.set(key, { name: e.authorName, handle, commits: 1 });
  }
  // Merge a name-only entry into a handle entry with the same display name.
  const list = [...map.values()];
  const byName = new Map(list.filter((c) => c.handle).map((c) => [c.name.toLowerCase(), c]));
  const out = [];
  for (const c of list) {
    if (!c.handle && byName.has(c.name.toLowerCase())) {
      /** @type {any} */ (byName.get(c.name.toLowerCase())).commits += c.commits;
      continue;
    }
    out.push(c);
  }
  return out.sort((a, b) => b.commits - a.commits || a.name.localeCompare(b.name));
}

/** @param {string} root @param {string|null} sub */
function readPackageVersion(root, sub) {
  const candidates = sub ? [join(root, sub, 'package.json'), join(root, 'package.json')] : [join(root, 'package.json')];
  for (const p of candidates) {
    if (!existsSync(p)) continue;
    try {
      const v = JSON.parse(readFileSync(p, 'utf8')).version;
      if (typeof v === 'string') return v;
    } catch { /* ignore unreadable package.json */ }
  }
  return null;
}
