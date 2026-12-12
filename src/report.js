// Terminal formatting. Colors turn off with --no-color, NO_COLOR, or when
// stdout is not a TTY.

/** @param {boolean} on */
export function palette(on) {
  const wrap = (/** @type {number} */ a, /** @type {number} */ b) => (/** @type {string} */ s) => (on ? `\x1b[${a}m${s}\x1b[${b}m` : s);
  return {
    bold: wrap(1, 22),
    dim: wrap(2, 22),
    red: wrap(31, 39),
    green: wrap(32, 39),
    yellow: wrap(33, 39),
    blue: wrap(34, 39),
    cyan: wrap(36, 39),
    magenta: wrap(35, 39),
  };
}

/** @param {{ noColor?: boolean, stream?: { isTTY?: boolean } }} opts */
export function colorEnabled({ noColor = false, stream = process.stdout } = {}) {
  if (noColor) return false;
  if (process.env.NO_COLOR !== undefined && process.env.NO_COLOR !== '') return false;
  if (process.env.FORCE_COLOR && process.env.FORCE_COLOR !== '0') return true;
  return Boolean(stream && stream.isTTY);
}

/** @param {string} text @param {string} pad */
export function indent(text, pad = '  ', blank = false) {
  return text.split('\n').map((l) => (l || blank ? (pad + l).replace(/\s+$/, l ? '' : '') : l)).join('\n');
}

const SEV_ORDER = { error: 0, warn: 1, info: 2 };

/**
 * @param {{ severity: string, rule: string, message: string, post?: number }[]} findings
 * @param {ReturnType<typeof palette>} c
 */
export function findingLines(findings, c) {
  return [...findings]
    .sort((a, b) => (SEV_ORDER[/** @type {'error'} */ (a.severity)] ?? 3) - (SEV_ORDER[/** @type {'error'} */ (b.severity)] ?? 3))
    .map((f) => {
      const sev = f.severity === 'error' ? c.red('error') : f.severity === 'warn' ? c.yellow('warn ') : c.blue('info ');
      return `${sev} ${c.dim(f.rule.padEnd(18))} ${f.post ? `post ${f.post}: ` : ''}${f.message}`;
    });
}

/** @param {{ severity: string, rule: string, message: string }[]} findings */
export function findingsMarkdown(findings) {
  if (!findings.length) return 'No findings.';
  const rows = findings.map((f) => `| ${f.severity} | \`${f.rule}\` | ${f.message.replace(/\|/g, '\\|')} |`);
  return ['| Severity | Rule | Message |', '| --- | --- | --- |', ...rows].join('\n');
}
