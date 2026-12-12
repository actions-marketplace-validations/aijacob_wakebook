import { exactTag, nearestTag, refExists, GitError } from './git.js';

/**
 * @typedef {object} ResolvedRange
 * @property {string|null} from      Start ref (exclusive), null for the start of history.
 * @property {string} to             End ref (inclusive).
 * @property {string|null} since     Date filter, when --since was given.
 * @property {string|null} range     The string passed to git log, e.g. "v1.0.0..HEAD".
 * @property {string|null} fromTag   Tag used as the start, if any.
 * @property {string|null} toTag     Tag at the end ref, if the end is a release tag.
 * @property {string} tagMatch       Glob used to find version tags.
 * @property {'tag'|'refs'|'since'|'all'} mode
 */

/**
 * Work out which commits to read.
 *
 * Default: from the last version tag to HEAD. When HEAD itself carries a
 * version tag (you just tagged a release), the range is the previous tag to
 * that tag, so release notes describe the tag that was pushed.
 *
 * @param {{ cwd: string, from?: string|null, to?: string|null, since?: string|null, tagPrefix?: string|null }} opts
 * @returns {ResolvedRange}
 */
export function resolveRange({ cwd, from = null, to = null, since = null, tagPrefix = null }) {
  const end = to || 'HEAD';
  if (!refExists(end, cwd)) throw new GitError(`unknown ref "${end}"`);
  const tagMatch = `${tagPrefix ?? ''}*[0-9]*`;
  const toTag = exactTag(end, cwd, tagMatch);

  if (from) {
    if (!refExists(from, cwd)) throw new GitError(`unknown ref "${from}"`);
    return { from, to: end, since, range: `${from}..${end}`, fromTag: looksLikeTag(from, cwd, tagMatch) ? from : null, toTag, tagMatch, mode: 'refs' };
  }
  if (since) {
    return { from: null, to: end, since, range: end, fromTag: null, toTag, tagMatch, mode: 'since' };
  }
  const startFrom = toTag ? `${end}^` : end;
  const fromTag = refExists(startFrom, cwd) ? nearestTag(startFrom, cwd, tagMatch) : null;
  if (fromTag) {
    return { from: fromTag, to: end, since: null, range: `${fromTag}..${end}`, fromTag, toTag, tagMatch, mode: 'tag' };
  }
  return { from: null, to: end, since: null, range: end, fromTag: null, toTag, tagMatch, mode: 'all' };
}

/** @param {string} ref @param {string} cwd @param {string} match */
function looksLikeTag(ref, cwd, match) {
  return exactTag(ref, cwd, match) === ref;
}
