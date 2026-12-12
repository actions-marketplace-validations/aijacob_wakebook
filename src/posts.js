// Deterministic post templates. No AI calls: the agent skill rewrites these
// in the author's voice and lints its drafts with `wakebook lint-post`.
import { highlights, contributorText } from './release.js';
import { xLength, blueskyLength } from './lint-post.js';

/**
 * @typedef {object} PostContext
 * @property {string} name
 * @property {string|null} version
 * @property {string|null} description
 * @property {string|null} link
 * @property {string|null} install
 * @property {string[]} hashtags
 */

/**
 * @param {import('./analyze.js').Analysis} a
 * @param {import('./config.js').Config} config
 * @param {{ name?: string|null, description?: string|null, private?: boolean, bin?: unknown }|null} pkg
 * @returns {PostContext}
 */
export function postContext(a, config, pkg) {
  const name = config.project.name || (pkg && pkg.name) || (a.repo && a.repo.name) || 'this project';
  const tag = a.version.tag;
  const releaseLink = a.repo && a.repo.host === 'github' && a.repo.url && tag ? `${a.repo.url}/releases/tag/${tag}` : null;
  const link = config.posts.link || config.project.url || releaseLink || (a.repo && a.repo.url) || null;
  const install = config.project.install || (pkg && pkg.name && !pkg.private ? (pkg.bin ? `npx ${pkg.name}@latest` : `npm install ${pkg.name}@latest`) : null);
  return {
    name,
    version: a.version.next,
    description: config.project.description || (pkg && pkg.description) || null,
    link,
    install,
    hashtags: config.posts.hashtags.slice(0, config.posts.maxHashtags).map((h) => (h.startsWith('#') ? h : `#${h}`)),
  };
}

/** @param {import('./analyze.js').Entry} e */
function plain(e) {
  const d = e.description.replace(/`/g, '');
  return e.scope && e.scope !== 'deps' ? `${d} (${e.scope})` : d;
}

/** @param {string} s */
function lowerFirst(s) {
  return s && /^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s;
}

/**
 * The first sentence of a commit body, when the body opens with prose. Squash
 * merge bodies (lists of commit subjects, "---" rules) are skipped.
 * @param {string} s
 */
function firstSentence(s) {
  const para = (s || '').replace(/\r\n/g, '\n').split(/\n\s*\n/)[0].trim();
  if (!para) return null;
  if (/^[*\-#>|]|^\d+[.)]\s/.test(para)) return null;
  if (/-{3,}|https?:\/\//.test(para)) return null;
  if (/^[a-z]+(\([^)]*\))?!?:\s/i.test(para)) return null;
  if (para.split('\n').some((l) => /^\s*([*\-]|[a-z]+(\([^)]*\))?!?:)\s/i.test(l))) return null;
  const clean = para.replace(/\n/g, ' ').replace(/<!--.*?-->/g, '').replace(/[*_`>]/g, '').replace(/\s+/g, ' ').trim();
  const m = /^(.+?[.!?])(\s|$)/.exec(clean);
  if (!m) return null;
  const sentence = m[1].trim();
  const words = sentence.split(' ');
  if (words.length < 4 || words.length > 28) return null;
  return sentence;
}

/** @param {import('./analyze.js').Analysis} a */
function counts(a) {
  const n = (/** @type {string} */ s) => (a.sections[s] || []).length;
  const parts = [];
  if (n('Added')) parts.push(`${n('Added')} new feature${n('Added') === 1 ? '' : 's'}`);
  if (n('Fixed')) parts.push(`${n('Fixed')} fix${n('Fixed') === 1 ? '' : 'es'}`);
  const other = n('Changed') + n('Deprecated') + n('Removed') + n('Security');
  if (other) parts.push(`${other} other change${other === 1 ? '' : 's'}`);
  if (!parts.length) return null;
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/**
 * LinkedIn: hook line, 3 to 5 concrete changes, one link.
 * @param {import('./analyze.js').Analysis} a @param {PostContext} ctx
 */
export function linkedin(a, ctx) {
  const top = highlights(a.visible, 5);
  const v = ctx.version ? ` ${ctx.version}` : '';
  const lines = [];
  const lead = top[0] ? `: ${lowerFirst(plain(top[0]))}` : '';
  let hook = `${ctx.name}${v} is out${lead}.`;
  if (hook.length > 140) hook = `${ctx.name}${v} is out.`;
  lines.push(hook, '');
  const c = counts(a);
  if (ctx.description) lines.push(`${ctx.name}: ${ctx.description.replace(/\.$/, '')}.${c ? ` This release brings ${c}.` : ''}`, '');
  else if (c) lines.push(`This release brings ${c}.`, '');
  if (top.length) {
    lines.push('What changed:', '');
    for (const e of top) {
      const detail = firstSentence(e.body);
      lines.push(`- ${plain(e)}${detail && detail.toLowerCase() !== plain(e).toLowerCase() ? `. ${detail}` : ''}`);
    }
    lines.push('');
  }
  const breaking = a.visible.filter((e) => e.breaking);
  if (breaking.length) {
    const note = breaking[0].breakingNote && breaking[0].breakingNote !== 'Breaking change' ? ` ${breaking[0].breakingNote.replace(/\.?$/, '.')}` : '';
    lines.push(`${breaking.length === 1 ? 'One change is' : `${breaking.length} changes are`} breaking, so read the release notes before you upgrade.${note}`, '');
  }
  if (ctx.install) lines.push(`Try it with ${ctx.install}`, '');
  if (a.contributors.length > 1) lines.push(`Thanks to ${contributorText(a.contributors.slice(0, 6))} for their work on this release.`, '');
  if (ctx.link) lines.push(`Release notes and full changelog: ${ctx.link}`);
  if (ctx.hashtags.length) lines.push('', ctx.hashtags.join(' '));
  return lines.join('\n').trim();
}

/**
 * Fit as many changes as the limit allows into one post.
 * @param {import('./analyze.js').Analysis} a @param {PostContext} ctx
 * @param {(s: string) => number} measure @param {number} limit
 */
function single(a, ctx, measure, limit) {
  const top = highlights(a.visible, 3).map((e) => lowerFirst(plain(e)));
  const v = ctx.version ? ` ${ctx.version}` : '';
  const tail = ctx.link ? ` ${ctx.link}` : '';
  const tags = ctx.hashtags.length ? `\n\n${ctx.hashtags.slice(0, 2).join(' ')}` : '';
  for (let n = top.length; n >= 0; n -= 1) {
    const list = top.slice(0, n);
    const body = list.length === 0 ? '' : list.length === 1 ? `: ${list[0]}` : `: ${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
    for (const t of [tags, '']) {
      const text = `${ctx.name}${v} is out${body}.${tail}${t}`;
      if (measure(text) <= limit) return text;
    }
  }
  // Even the bare announcement is too long: cut the first change.
  const first = top[0] || '';
  let cut = first;
  while (cut.length > 10 && measure(`${ctx.name}${v} is out: ${cut}...${tail}`) > limit) cut = cut.slice(0, -5);
  return `${ctx.name}${v} is out: ${cut}...${tail}`;
}

/** @param {import('./analyze.js').Analysis} a @param {PostContext} ctx @param {import('./config.js').Config} config */
export function x(a, ctx, config) {
  return single(a, ctx, xLength, config.posts.x.maxChars);
}

/** @param {import('./analyze.js').Analysis} a @param {PostContext} ctx @param {import('./config.js').Config} config */
export function bluesky(a, ctx, config) {
  return single(a, ctx, blueskyLength, config.posts.bluesky.maxChars);
}

/**
 * Thread of up to maxThread posts: intro, changes, link.
 * @param {import('./analyze.js').Analysis} a @param {PostContext} ctx
 * @param {import('./config.js').Config} config @param {'x'|'bluesky'} channel
 * @returns {string[]}
 */
export function thread(a, ctx, config, channel) {
  const measure = channel === 'x' ? xLength : blueskyLength;
  const limit = channel === 'x' ? config.posts.x.maxChars : config.posts.bluesky.maxChars;
  const max = config.posts.x.maxThread;
  const v = ctx.version ? ` ${ctx.version}` : '';
  const c = counts(a);
  const intro = `${ctx.name}${v} is out${c ? ` with ${c}` : ''}. Here is what changed.`;
  const lastParts = [];
  if (ctx.link) lastParts.push(`Release notes: ${ctx.link}`);
  if (ctx.install) lastParts.push(`Try it: ${ctx.install}`);
  if (ctx.hashtags.length) lastParts.push(ctx.hashtags.slice(0, 2).join(' '));
  const last = lastParts.join('\n\n');

  const items = highlights(a.visible, a.visible.length).map((e) => `- ${plain(e)}`);
  const middle = [];
  let current = '';
  let used = 0;
  const room = max - 1 - (last ? 1 : 0);
  for (const item of items) {
    const next = current ? `${current}\n${item}` : item;
    if (measure(next) <= limit) { current = next; used += 1; continue; }
    if (current) middle.push(current);
    if (middle.length >= room) break;
    current = measure(item) <= limit ? item : `${item.slice(0, limit - 4)}...`;
    used += 1;
  }
  if (current && middle.length < room) middle.push(current);
  if (used < items.length && middle.length) {
    const rest = items.length - used;
    const note = `\nand ${rest} more in the release notes.`;
    const lastMid = middle[middle.length - 1];
    if (measure(lastMid + note) <= limit) middle[middle.length - 1] = lastMid + note;
  }
  return [intro, ...middle, ...(last ? [last] : [])].slice(0, max);
}

/** README block. @param {import('./analyze.js').Analysis} a @param {PostContext} ctx */
export function readme(a, ctx) {
  const top = highlights(a.visible, 5);
  const lines = [`### What's new in ${ctx.version || 'this release'}`, ''];
  for (const e of top) lines.push(`- ${e.breaking ? '**Breaking:** ' : ''}${plain(e)}`);
  if (!top.length) lines.push('- No user-facing changes.');
  if (ctx.link) lines.push('', `[Release notes](${ctx.link})`);
  return lines.join('\n');
}
