// Small text helpers shared by the changelog, posts and commit lint.

/** Past tense and third person forms of common leading verbs, mapped to the imperative. */
export const VERB_BASE = {
  added: 'add', adds: 'add', adding: 'add',
  fixed: 'fix', fixes: 'fix', fixing: 'fix',
  removed: 'remove', removes: 'remove', removing: 'remove',
  updated: 'update', updates: 'update', updating: 'update',
  changed: 'change', changes: 'change', changing: 'change',
  improved: 'improve', improves: 'improve', improving: 'improve',
  deleted: 'delete', deletes: 'delete',
  created: 'create', creates: 'create',
  implemented: 'implement', implements: 'implement',
  refactored: 'refactor', refactors: 'refactor',
  renamed: 'rename', renames: 'rename',
  moved: 'move', moves: 'move',
  bumped: 'bump', bumps: 'bump',
  upgraded: 'upgrade', upgrades: 'upgrade',
  introduced: 'introduce', introduces: 'introduce',
  replaced: 'replace', replaces: 'replace',
  supported: 'support', supports: 'support',
  allowed: 'allow', allows: 'allow',
  enabled: 'enable', enables: 'enable',
  disabled: 'disable', disables: 'disable',
  corrected: 'correct', corrects: 'correct',
  prevented: 'prevent', prevents: 'prevent',
  resolved: 'resolve', resolves: 'resolve',
  deprecated: 'deprecate', deprecates: 'deprecate',
  dropped: 'drop', drops: 'drop',
  optimized: 'optimize', optimizes: 'optimize', optimised: 'optimise',
  documented: 'document', documents: 'document',
  cleaned: 'clean', cleans: 'clean',
  handled: 'handle', handles: 'handle',
  exposed: 'expose', exposes: 'expose',
  reworked: 'rework', reworks: 'rework',
  switched: 'switch', switches: 'switch',
  made: 'make', makes: 'make',
  used: 'use', uses: 'use',
};

/**
 * Turn a leading past-tense or third-person verb into the imperative:
 * "Fixed crash" -> "Fix crash". Keeps the original capitalisation style.
 * @param {string} s
 */
export function imperative(s) {
  const m = /^(\s*)([A-Za-z]+)(.*)$/s.exec(s);
  if (!m) return s;
  const word = m[2];
  const base = VERB_BASE[/** @type {keyof typeof VERB_BASE} */ (word.toLowerCase())];
  if (!base) return s;
  const cased = /^[A-Z]/.test(word) ? base[0].toUpperCase() + base.slice(1) : base;
  return `${m[1]}${cased}${m[3]}`;
}

/** @param {string} s */
export function upperFirst(s) {
  return s && /^[a-z]/.test(s) && !/^[a-z]+[A-Z]/.test(s) ? s[0].toUpperCase() + s.slice(1) : s;
}

/** Subjects that say nothing about the change. */
export const VAGUE_SUBJECT = /^(wip|w\.i\.p\.?|misc|minor|minor (changes|fixes|updates)|update[sd]?|changes?|fix(es)?|tweaks?|clean ?up|stuff|temp|tmp|testing|test|oops|typo|asdf|commit|save|more|progress|small (changes|fixes)|(address|apply|fix|resolve)(ed|es|ing)? (code )?(review|pr) (comments|feedback|suggestions)|apply suggestions? from code review|[.\-_]+|\d+)$/i;
