import { SECTIONS } from './classify.js';
import { entryLine } from './changelog.js';

/** @param {import('./analyze.js').Entry} e */
export function score(e) {
  let s = { security: 60, feat: 50, remove: 45, deprecate: 44, fix: 40, perf: 30 }[/** @type {'feat'} */ (e.type)] || 10;
  if (e.breaking) s += 100;
  if (e.scope) s += 2;
  if (e.pr) s += 3;
  if (e.confidence === 'high') s += 2;
  if (e.confidence === 'low') s -= 5;
  // Bigger changes lead among equals: up to 8 points for the lines touched.
  s += Math.min(8, Math.log2(1 + (e.size || 0)));
  return s;
}

/**
 * The entries most worth leading with: breaking changes, then features, then
 * fixes. Order among equals keeps the newest first.
 * @param {import('./analyze.js').Entry[]} visible @param {number} n
 */
export function highlights(visible, n) {
  return visible
    .map((e, i) => ({ e, i }))
    .sort((a, b) => score(b.e) - score(a.e) || a.i - b.i)
    .slice(0, n)
    .map((x) => x.e);
}

/** @param {{ name: string, handle: string|null }[]} list */
export function contributorText(list) {
  const names = list.map((c) => (c.handle ? `@${c.handle}` : c.name));
  if (!names.length) return '';
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * Release notes markdown: highlights, grouped list, contributors.
 * @param {import('./analyze.js').Analysis} a
 * @param {import('./config.js').Config} config
 */
export function renderRelease(a, config) {
  const opts = { showHashes: config.changelog.showHashes, linkPRs: config.changelog.linkPRs };
  const lines = [];
  const top = highlights(a.visible, config.release.highlights);
  if (top.length) {
    lines.push('## Highlights', '');
    for (const e of top) lines.push(entryLine(e, opts).split('\n')[0]);
    lines.push('');
  }
  lines.push("## What's changed", '');
  let any = false;
  for (const s of SECTIONS) {
    const list = a.sections[s] || [];
    if (!list.length) continue;
    any = true;
    lines.push(`### ${s}`, '');
    for (const e of list) lines.push(entryLine(e, opts));
    lines.push('');
  }
  if (!any) lines.push('No user-facing changes.', '');
  if (a.contributors.length) {
    lines.push('## Contributors', '', `Thanks to ${contributorText(a.contributors)}.`, '');
  }
  if (a.compare) {
    const label = a.range.fromTag ? `${a.range.fromTag}...${a.range.toTag || 'HEAD'}` : a.range.toTag || 'compare';
    lines.push(`**Full changelog:** [${label}](${a.compare})`);
  }
  return lines.join('\n').trim() + '\n';
}

/**
 * Release title, e.g. "v1.3.0".
 * @param {import('./analyze.js').Analysis} a
 */
export function releaseTitle(a) {
  return a.version.tag || (a.version.next ? `v${a.version.next}` : 'Unreleased');
}
