// Keep a Changelog rendering and merging. Writing only replaces the section
// being generated (and an [Unreleased] section it supersedes). Every older
// section is left byte for byte as it was.
import { SECTIONS } from './classify.js';
import { compareUrl } from './github.js';

export const HEADER = [
  '# Changelog',
  '',
  'All notable changes to this project are documented in this file.',
  '',
  'The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),',
  'and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).',
].join('\n');

/**
 * @param {import('./analyze.js').Entry} e
 * @param {{ showHashes: boolean, linkPRs: boolean }} opts
 */
export function entryLine(e, { showHashes, linkPRs }) {
  const parts = [];
  if (e.breaking) parts.push('**BREAKING:**');
  if (e.scope && e.scope !== 'deps' && e.scope.toLowerCase() !== String(e.section || '').toLowerCase()) parts.push(`**${e.scope}:**`);
  parts.push(e.description);
  const refs = [];
  if (linkPRs && e.pr) refs.push(e.pr.url ? `[#${e.pr.number}](${e.pr.url})` : `#${e.pr.number}`);
  else if (showHashes) refs.push(e.url ? `[${e.short}](${e.url})` : e.short);
  let line = `- ${parts.join(' ')}${refs.length ? ` (${refs.join(', ')})` : ''}`;
  if (e.breaking && e.breakingNote && e.breakingNote !== 'breaking change' && e.breakingNote !== e.description) {
    line += `\n  ${e.breakingNote}`;
  }
  return line;
}

/**
 * Title and links for the section being generated.
 * @param {import('./analyze.js').Analysis} a
 * @param {{ releaseAs?: string|null, date?: string|null, unreleasedTitle?: string }} opts
 */
export function sectionMeta(a, { releaseAs = null, date = null, unreleasedTitle = 'Unreleased' } = {}) {
  const prefix = a.version.prefix;
  const fromTag = a.range.fromTag;
  if (a.version.released || releaseAs) {
    const version = releaseAs || /** @type {string} */ (a.version.next);
    const tag = a.version.released && !releaseAs ? /** @type {string} */ (a.range.toTag) : `${prefix}${version}`;
    const day = date || (a.version.released && a.entries[0] ? a.entries[0].date.slice(0, 10) : today());
    return {
      key: version,
      title: `[${version}] - ${day}`,
      tag,
      link: compareUrl(a.repo, fromTag, tag),
      unreleasedLink: compareUrl(a.repo, tag, 'HEAD'),
    };
  }
  return {
    key: unreleasedTitle,
    title: `[${unreleasedTitle}]`,
    tag: null,
    link: fromTag ? compareUrl(a.repo, fromTag, 'HEAD') : null,
    unreleasedLink: null,
  };
}

export function today() {
  const d = new Date();
  const pad = (/** @type {number} */ n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Render one version section.
 * @param {import('./analyze.js').Analysis} a
 * @param {{ title: string }} meta
 * @param {{ showHashes: boolean, linkPRs: boolean }} opts
 */
export function renderSection(a, meta, opts) {
  const lines = [`## ${meta.title}`];
  let any = false;
  for (const s of SECTIONS) {
    const list = a.sections[s] || [];
    if (!list.length) continue;
    any = true;
    lines.push('', `### ${s}`, '');
    for (const e of list) lines.push(entryLine(e, opts));
  }
  if (!any) lines.push('', '_No user-facing changes._');
  return lines.join('\n');
}

const LINK_REF = /^\[[^\]]+\]:\s*\S+/;

/**
 * Split an existing changelog into preamble, sections and the trailing block
 * of link references.
 * @param {string} text
 */
export function parseChangelog(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  while (lines.length && lines[lines.length - 1].trim() === '') lines.pop();
  let linkStart = lines.length;
  while (linkStart > 0 && (LINK_REF.test(lines[linkStart - 1]) || lines[linkStart - 1].trim() === '')) linkStart -= 1;
  while (linkStart < lines.length && lines[linkStart].trim() === '') linkStart += 1;
  const links = lines.slice(linkStart);
  const body = lines.slice(0, linkStart);
  /** @type {string[]} */
  let preamble = [];
  /** @type {{ heading: string, key: string, lines: string[] }[]} */
  const sections = [];
  for (const line of body) {
    const m = /^##\s+(.*)$/.exec(line);
    if (m) {
      const k = /^\[?([^\]\s]+)\]?/.exec(m[1].trim());
      sections.push({ heading: line, key: k ? k[1] : m[1].trim(), lines: [line] });
    } else if (sections.length) {
      sections[sections.length - 1].lines.push(line);
    } else {
      preamble.push(line);
    }
  }
  while (preamble.length && preamble[preamble.length - 1].trim() === '') preamble.pop();
  for (const s of sections) while (s.lines.length && s.lines[s.lines.length - 1].trim() === '') s.lines.pop();
  return { preamble, sections, links };
}

/**
 * Merge a freshly rendered section into an existing changelog. Works on line
 * ranges so text outside the replaced section and link lines is untouched.
 * @param {string|null} existing
 * @param {string} section
 * @param {{ key: string, link: string|null, unreleasedLink: string|null, unreleasedTitle?: string }} meta
 */
export function mergeChangelog(existing, section, meta) {
  const unreleased = (meta.unreleasedTitle || 'Unreleased').toLowerCase();
  const isRelease = meta.key.toLowerCase() !== unreleased;
  if (!existing || !existing.trim()) {
    const links = [];
    if (isRelease && meta.link) links.push(`[${meta.key}]: ${meta.link}`);
    if (!isRelease && meta.link) links.push(`[${meta.key}]: ${meta.link}`);
    return `${HEADER}\n\n${section}\n${links.length ? `\n${links.join('\n')}\n` : ''}`;
  }
  const eol = existing.includes('\r\n') ? '\r\n' : '\n';
  const lines = existing.replace(/\r\n/g, '\n').split('\n');
  const hadFinalNewline = lines[lines.length - 1] === '';
  if (hadFinalNewline) lines.pop();

  // Trailing link reference block.
  let linkStart = lines.length;
  while (linkStart > 0 && (LINK_REF.test(lines[linkStart - 1]) || lines[linkStart - 1].trim() === '')) linkStart -= 1;
  while (linkStart < lines.length && lines[linkStart].trim() === '') linkStart += 1;
  const hasLinks = linkStart < lines.length;

  // Section ranges before the link block.
  /** @type {{ start: number, end: number, key: string }[]} */
  const ranges = [];
  for (let i = 0; i < (hasLinks ? linkStart : lines.length); i += 1) {
    const m = /^##\s+(.*)$/.exec(lines[i]);
    if (!m) continue;
    const k = /^\[?([^\]\s]+)\]?/.exec(m[1].trim());
    if (ranges.length) ranges[ranges.length - 1].end = i;
    ranges.push({ start: i, end: hasLinks ? linkStart : lines.length, key: (k ? k[1] : m[1].trim()).toLowerCase() });
  }
  const firstHeading = ranges.length ? ranges[0].start : -1;
  const remove = ranges.filter((r) => r.key === meta.key.toLowerCase() || (isRelease && r.key === unreleased));

  // Link edits first (they sit after every section, so indexes above stay valid).
  if (hasLinks || meta.link) {
    const keyOf = (/** @type {string} */ l) => (/^\[([^\]]+)\]:/.exec(l) || [])[1]?.toLowerCase();
    const linkLines = hasLinks ? lines.slice(linkStart) : [];
    const find = (/** @type {string} */ k) => linkLines.findIndex((l) => keyOf(l) === k.toLowerCase());
    if (isRelease) {
      const ui = find(unreleased);
      if (ui >= 0) {
        if (meta.unreleasedLink) linkLines[ui] = `${linkLines[ui].slice(0, linkLines[ui].indexOf(':'))}: ${meta.unreleasedLink}`;
        else linkLines.splice(ui, 1);
      }
      if (meta.link) {
        const vi = find(meta.key);
        const line = `[${meta.key}]: ${meta.link}`;
        if (vi >= 0) linkLines[vi] = line;
        else {
          const after = find(unreleased);
          linkLines.splice(after >= 0 ? after + 1 : 0, 0, line);
        }
      }
    } else if (meta.link) {
      const ui = find(unreleased);
      const line = `[${meta.key}]: ${meta.link}`;
      if (ui >= 0) linkLines[ui] = line;
      else linkLines.unshift(line);
    }
    if (hasLinks) lines.splice(linkStart, lines.length - linkStart, ...linkLines);
    else if (linkLines.length) {
      while (lines.length && lines[lines.length - 1].trim() === '') lines.pop();
      lines.push('', ...linkLines);
    }
  }

  for (const r of [...remove].sort((a, b) => b.start - a.start)) lines.splice(r.start, r.end - r.start);

  const block = [...section.split('\n'), ''];
  let at;
  if (firstHeading >= 0) {
    at = firstHeading;
    lines.splice(at, 0, ...block);
  } else {
    at = hasLinks ? linkStart : lines.length;
    while (at > 0 && lines[at - 1].trim() === '') at -= 1;
    lines.splice(at, 0, '', ...block);
    at += 1;
  }
  // One blank line after the new section, however much followed it before.
  const after = at + block.length;
  while (after < lines.length && lines[after].trim() === '') lines.splice(after, 1);
  let text = lines.join('\n');
  if (!text.endsWith('\n')) text += '\n';
  return eol === '\r\n' ? text.replace(/\n/g, '\r\n') : text;
}
