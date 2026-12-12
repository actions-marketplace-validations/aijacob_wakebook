// Small semver helpers. Enough for suggesting the next release; not a full
// implementation of the spec's precedence rules for build metadata.

/**
 * @typedef {object} SemVer
 * @property {number} major
 * @property {number} minor
 * @property {number} patch
 * @property {string[]} pre
 */

const SEMVER = /(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

/**
 * Parse a version or a tag such as "v1.2.3" or "pkg@1.2.3".
 * @param {string|null|undefined} input
 * @returns {SemVer|null}
 */
export function parse(input) {
  if (!input) return null;
  const m = SEMVER.exec(String(input).trim());
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    pre: m[4] ? m[4].split('.') : [],
  };
}

/** @param {SemVer} v */
export function format(v) {
  return `${v.major}.${v.minor}.${v.patch}${v.pre.length ? `-${v.pre.join('.')}` : ''}`;
}

/**
 * Text before the version in a tag: "v" in "v1.2.3", "pkg@" in "pkg@1.2.3".
 * @param {string|null} tag
 */
export function tagPrefixOf(tag) {
  if (!tag) return null;
  const m = /^(.*?)(\d+\.\d+\.\d+.*)$/.exec(tag);
  return m ? m[1] : null;
}

/**
 * @typedef {'major'|'minor'|'patch'|'prerelease'|'none'|'initial'} BumpKind
 */

/**
 * Decide the next version.
 *
 * Rules (documented in docs/rules.md):
 * - Breaking change: major. In 0.x with zeroMajor "shift": minor.
 * - Feature: minor. In 0.x with zeroMajor "shift": patch.
 * - Anything else that shows up in the changelog: patch.
 * - Current version is a prerelease: bump the prerelease number.
 * - No previous version: "initial" release, 0.1.0 unless a fallback is given.
 *
 * @param {{ current: string|null, breaking: boolean, features: boolean, changes: boolean,
 *   zeroMajor?: 'shift'|'semver', fallback?: string|null }} input
 * @returns {{ current: string|null, next: string|null, bump: BumpKind, reason: string }}
 */
export function suggest({ current, breaking, features, changes, zeroMajor = 'shift', fallback = null }) {
  const cur = parse(current);
  if (!cur) {
    const fb = parse(fallback);
    const next = fb && !(fb.major === 0 && fb.minor === 0 && fb.patch === 0) ? format(fb) : '0.1.0';
    return { current: null, next, bump: 'initial', reason: 'no earlier version tag, so this is the first release' };
  }
  if (!breaking && !features && !changes) {
    return { current: format(cur), next: null, bump: 'none', reason: 'nothing user-facing since the last tag' };
  }
  if (cur.pre.length) {
    const pre = [...cur.pre];
    const lastNum = pre.length && /^\d+$/.test(pre[pre.length - 1]) ? Number(pre.pop()) : null;
    pre.push(String(lastNum === null ? 1 : lastNum + 1));
    const next = { ...cur, pre };
    return { current: format(cur), next: format(next), bump: 'prerelease', reason: 'current version is a prerelease' };
  }
  const zero = cur.major === 0 && zeroMajor === 'shift';
  /** @type {BumpKind} */
  let bump;
  let reason;
  if (breaking) {
    bump = zero ? 'minor' : 'major';
    reason = zero ? 'breaking change in 0.x bumps the minor version' : 'breaking change';
  } else if (features) {
    bump = zero ? 'patch' : 'minor';
    reason = zero ? 'new feature in 0.x bumps the patch version' : 'new feature';
  } else {
    bump = 'patch';
    reason = 'fixes and other changes only';
  }
  const next = { major: cur.major, minor: cur.minor, patch: cur.patch, pre: [] };
  if (bump === 'major') { next.major += 1; next.minor = 0; next.patch = 0; }
  if (bump === 'minor') { next.minor += 1; next.patch = 0; }
  if (bump === 'patch') { next.patch += 1; }
  return { current: format(cur), next: format(next), bump, reason };
}
