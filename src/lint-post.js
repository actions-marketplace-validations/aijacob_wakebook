// Post lint. Used on the CLI's own template output and, through
// `wakebook lint-post`, on drafts the agent skill writes. Rule ids match
// docs/rules.md.

export const CHANNELS = ['linkedin', 'x', 'bluesky', 'readme'];

const URL_RE = /\bhttps?:\/\/[^\s<>()]+[^\s<>().,!?;:'"]|\b(?:[a-z0-9-]+\.)+(?:com|org|net|io|dev|ae|ai|co|app|me|sh|so|xyz|gg|tech|page|site|info|in|uk)(?![\w-])(?:\/[^\s<>()]*[^\s<>().,!?;:'"])?/gi;
const HASHTAG_RE = /(^|[^\p{L}\p{N}_&/])#([\p{L}_][\p{L}\p{N}_]*)/gu;
const EMOJI_RE = /\p{Extended_Pictographic}/u;
const segmenter = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('en', { granularity: 'grapheme' }) : null;

/** @param {string} s @returns {string[]} */
export function graphemes(s) {
  if (segmenter) return Array.from(segmenter.segment(s), (x) => x.segment);
  return Array.from(s);
}

/** @param {string} s */
export function links(s) {
  return s.match(URL_RE) || [];
}

/** @param {string} s */
export function hashtags(s) {
  return Array.from(s.matchAll(HASHTAG_RE), (m) => `#${m[2]}`);
}

/** @param {string} s */
export function wordCount(s) {
  return s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w) && !/^https?:\/\//.test(w)).length;
}

/** Weight of one code point under X's counting rules. @param {number} cp */
function xWeight(cp) {
  if ((cp >= 0 && cp <= 4351) || (cp >= 8192 && cp <= 8205) || (cp >= 8208 && cp <= 8223) || (cp >= 8242 && cp <= 8247)) return 1;
  return 2;
}

/**
 * Length as X counts it: every link is 23, emoji are 2, most Latin text is 1
 * per character and CJK is 2.
 * @param {string} s
 */
export function xLength(s) {
  let n = 0;
  const withoutLinks = s.replace(URL_RE, () => {
    n += 23;
    return '';
  });
  for (const g of graphemes(withoutLinks)) {
    if (EMOJI_RE.test(g)) { n += 2; continue; }
    for (const ch of g) n += xWeight(/** @type {number} */ (ch.codePointAt(0)));
  }
  return n;
}

/** Bluesky counts graphemes, links as written. @param {string} s */
export function blueskyLength(s) {
  return graphemes(s).length;
}

/** @param {string} s */
function emojiRuns(s) {
  let longest = 0;
  let run = 0;
  let total = 0;
  for (const g of graphemes(s)) {
    if (/^\s$/.test(g)) continue;
    if (EMOJI_RE.test(g)) { run += 1; total += 1; longest = Math.max(longest, run); } else run = 0;
  }
  return { longest, total };
}

/**
 * @typedef {object} Finding
 * @property {string} rule
 * @property {'error'|'warn'|'info'} severity
 * @property {string} message
 * @property {number} [post]  1-based index within a thread.
 */

/**
 * Split a thread written as posts separated by lines of "---".
 * @param {string} text
 */
export function splitThread(text) {
  return text.replace(/\r\n/g, '\n').split(/\n-{3,}\n/).map((p) => p.trim()).filter(Boolean);
}

/** @param {string} s */
function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Lint one post (or a thread for x and bluesky).
 * @param {string} text
 * @param {{ channel: string, config: import('./config.js').Config, banned: string[], thread?: boolean }} opts
 * @returns {{ findings: Finding[], stats: Record<string, number> }}
 */
export function lintPost(text, { channel, config, banned, thread = false }) {
  /** @type {Finding[]} */
  const findings = [];
  const posts = thread ? splitThread(text) : [text.trim()];
  const all = posts.join('\n');
  const stats = { words: wordCount(all), links: links(all).length, hashtags: hashtags(all).length, posts: posts.length };

  // Length per channel.
  if (channel === 'x') {
    if (thread && posts.length > config.posts.x.maxThread) {
      findings.push({ rule: 'thread-length', severity: 'error', message: `thread has ${posts.length} posts; the limit is ${config.posts.x.maxThread}` });
    }
    posts.forEach((p, i) => {
      const n = xLength(p);
      if (i === 0) stats.chars = n;
      if (n > config.posts.x.maxChars) findings.push({ rule: 'post-length', severity: 'error', message: `${n} characters as X counts them; the limit is ${config.posts.x.maxChars}`, ...(thread ? { post: i + 1 } : {}) });
    });
  } else if (channel === 'bluesky') {
    if (thread && posts.length > config.posts.x.maxThread) {
      findings.push({ rule: 'thread-length', severity: 'error', message: `thread has ${posts.length} posts; the limit is ${config.posts.x.maxThread}` });
    }
    posts.forEach((p, i) => {
      const n = blueskyLength(p);
      if (i === 0) stats.chars = n;
      if (n > config.posts.bluesky.maxChars) findings.push({ rule: 'post-length', severity: 'error', message: `${n} characters; Bluesky allows ${config.posts.bluesky.maxChars}`, ...(thread ? { post: i + 1 } : {}) });
    });
  } else if (channel === 'linkedin') {
    const { minWords, maxWords } = config.posts.linkedin;
    stats.chars = all.length;
    if (stats.words < minWords || stats.words > maxWords) {
      findings.push({ rule: 'linkedin-words', severity: 'error', message: `${stats.words} words; aim for ${minWords} to ${maxWords}` });
    }
    if (all.length > 3000) findings.push({ rule: 'post-length', severity: 'error', message: `${all.length} characters; LinkedIn allows 3000` });
    if (stats.links > 1) findings.push({ rule: 'link-count', severity: 'error', message: `${stats.links} links; use one` });
    if (stats.links === 0) findings.push({ rule: 'link-count', severity: 'warn', message: 'no link; add the repo or release link' });
    const first = all.split('\n').find((l) => l.trim()) || '';
    if (!first.trim()) findings.push({ rule: 'hook-line', severity: 'warn', message: 'post starts with an empty line' });
    else if (first.length > 150) findings.push({ rule: 'hook-line', severity: 'warn', message: `first line is ${first.length} characters; keep the hook under 150 so it shows before "see more"` });
    else if (links(first).length) findings.push({ rule: 'hook-line', severity: 'warn', message: 'first line is a link; lead with what changed' });
    const bullets = all.split('\n').filter((l) => /^\s*(?:[-*•→▸]|\d+[.)])\s+\S/.test(l)).length;
    stats.bullets = bullets;
    if (bullets < 3 || bullets > 5) findings.push({ rule: 'change-count', severity: 'warn', message: `${bullets} listed changes; 3 to 5 reads best` });
  } else {
    stats.chars = all.length;
  }

  // Style rules for every channel.
  if (all.includes('\u2014')) findings.push({ rule: 'em-dash', severity: 'error', message: 'contains an em dash; use a comma, colon or full stop' });
  if (/\s\u2013\s/.test(all)) findings.push({ rule: 'en-dash-as-dash', severity: 'warn', message: 'en dash used as a sentence dash' });
  if (/\s--\s/.test(all)) findings.push({ rule: 'double-hyphen-dash', severity: 'warn', message: '" -- " used as a dash' });
  const lower = all.toLowerCase();
  for (const phrase of banned) {
    const re = new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(phrase.toLowerCase())}($|[^\\p{L}\\p{N}])`, 'u');
    if (re.test(lower)) findings.push({ rule: 'banned-phrase', severity: 'error', message: `banned phrase "${phrase}"` });
  }
  if (channel !== 'readme' && stats.hashtags > config.posts.maxHashtags) {
    findings.push({ rule: 'hashtags', severity: 'error', message: `${stats.hashtags} hashtags; the limit is ${config.posts.maxHashtags}` });
  }
  const em = emojiRuns(all);
  if (em.longest >= 3) findings.push({ rule: 'emoji-wall', severity: 'error', message: `${em.longest} emoji in a row` });
  else if (em.total > 5) findings.push({ rule: 'emoji-wall', severity: 'warn', message: `${em.total} emoji in one post` });
  if (/\b(TODO|TBD|FIXME|lorem ipsum)\b|\{\{|\}\}|\[insert/i.test(all)) findings.push({ rule: 'placeholder', severity: 'error', message: 'contains a placeholder' });
  const bangs = (all.match(/!/g) || []).length;
  if (bangs > 2) findings.push({ rule: 'exclamation', severity: 'warn', message: `${bangs} exclamation marks` });
  return { findings, stats };
}

const ORDER = { info: 1, warn: 2, error: 3, none: 99 };

/**
 * Does any finding reach the --fail-on level?
 * @param {{ severity: string }[]} findings @param {string} failOn
 */
export function failsAt(findings, failOn) {
  const limit = ORDER[/** @type {keyof typeof ORDER} */ (failOn)] ?? 3;
  return findings.some((f) => (ORDER[/** @type {keyof typeof ORDER} */ (f.severity)] || 0) >= limit);
}
