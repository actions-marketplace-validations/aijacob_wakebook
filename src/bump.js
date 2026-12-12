// Writes a new version into manifest files. Only runs with --bump.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

/** @param {string} text */
function indentOf(text) {
  const m = /^[ \t]+(?=")/m.exec(text);
  return m ? m[0] : '  ';
}

/**
 * @param {string} root
 * @param {string[]} files  Paths relative to root.
 * @param {string} version
 * @param {{ dryRun?: boolean }} [opts]
 * @returns {{ file: string, from: string|null, to: string }[]}
 */
export function bumpFiles(root, files, version, { dryRun = false } = {}) {
  const changed = [];
  for (const rel of files) {
    const path = join(root, ...rel.split('/'));
    if (!existsSync(path)) continue;
    const text = readFileSync(path, 'utf8');
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    let out = text;
    let from = null;
    if (/\.json$/i.test(rel)) {
      const data = JSON.parse(text.replace(/^﻿/, ''));
      if (typeof data.version === 'string') { from = data.version; data.version = version; }
      if (data.packages && data.packages[''] && typeof data.packages[''].version === 'string') data.packages[''].version = version;
      if (Array.isArray(data.plugins)) {
        for (const p of data.plugins) if (p && typeof p.version === 'string') { from = from || p.version; p.version = version; }
      }
      if (data.metadata && typeof data.metadata.version === 'string') { from = from || data.metadata.version; data.metadata.version = version; }
      if (from === null) continue;
      out = JSON.stringify(data, null, indentOf(text)) + eol;
      if (eol === '\r\n') out = out.replace(/\r?\n/g, '\r\n');
    } else if (/\.toml$/i.test(rel)) {
      const m = /^(version\s*=\s*")([^"]+)(")/m.exec(text);
      if (!m) continue;
      from = m[2];
      out = text.replace(m[0], `${m[1]}${version}${m[3]}`);
    } else {
      continue;
    }
    if (out !== text) {
      if (!dryRun) writeFileSync(path, out);
      changed.push({ file: rel, from, to: version });
    }
  }
  return changed;
}
