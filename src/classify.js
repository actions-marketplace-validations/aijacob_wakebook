// Commit classification. Conventional Commits are parsed when present.
// Everything else is classified from PR labels, message keywords and the
// files a commit touched. Each rule is documented in docs/rules.md with the
// id that appears in a commit's `reasons` list.

/** Keep a Changelog sections, in the order they are written. */
export const SECTIONS = ['Added', 'Changed', 'Deprecated', 'Removed', 'Fixed', 'Security'];

/** Conventional type -> section. Types not listed are hidden by default. */
export const TYPE_SECTION = {
  feat: 'Added',
  fix: 'Fixed',
  perf: 'Changed',
  revert: 'Changed',
  deprecate: 'Deprecated',
  remove: 'Removed',
  security: 'Security',
  // Hidden unless config.changelog.includeTypes lists them.
  refactor: 'Changed',
  docs: 'Changed',
  test: 'Changed',
  ci: 'Changed',
  build: 'Changed',
  chore: 'Changed',
  style: 'Changed',
  deps: 'Changed',
  change: 'Changed',
};

export const DEFAULT_VISIBLE_TYPES = ['feat', 'fix', 'perf', 'revert', 'deprecate', 'remove', 'security', 'change'];

const CONVENTIONAL = /^(?<type>[a-zA-Z][\w-]*)(?:\((?<scope>[^()\r\n]*)\))?(?<bang>!)?:[ \t]*(?<desc>\S.*)$/;

/**
 * @typedef {object} Conventional
 * @property {string} type
 * @property {string|null} scope
 * @property {boolean} bang
 * @property {string} description
 */

/** @param {string} subject @returns {Conventional|null} */
export function parseConventional(subject) {
  const m = CONVENTIONAL.exec(subject.trim());
  if (!m || !m.groups) return null;
  return {
    type: m.groups.type.toLowerCase(),
    scope: m.groups.scope ? m.groups.scope.trim() || null : null,
    bang: Boolean(m.groups.bang),
    description: m.groups.desc.trim(),
  };
}

const TRAILER_LINE = /^[A-Za-z][A-Za-z0-9-]*(?:-[A-Za-z0-9]+)*:\s+\S/;
const GENERATED_LINE = /^\W{0,3}\s*generated (?:with|by)\b/i;

/**
 * Split a commit body into prose, breaking-change notes and trailers.
 * Trailers are lines like "Co-authored-by: x", "Signed-off-by: x" and the
 * "Generated with ..." lines some tools append.
 * @param {string} body
 * @returns {{ text: string, breaking: string|null, trailers: string[] }}
 */
export function splitBody(body) {
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  /** @type {string[]} */
  const trailers = [];
  /** @type {string|null} */
  let breaking = null;
  /** @type {string[]} */
  const kept = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const bc = /^BREAKING[ -]CHANGES?:\s*(.*)$/.exec(line);
    if (bc) {
      const rest = [bc[1]];
      while (i + 1 < lines.length && lines[i + 1].trim() !== '' && !TRAILER_LINE.test(lines[i + 1])) {
        i += 1;
        rest.push(lines[i]);
      }
      breaking = rest.join(' ').trim() || 'breaking change';
      continue;
    }
    if (GENERATED_LINE.test(line.trim())) { trailers.push(line.trim()); continue; }
    kept.push(line);
  }
  // Trailers live in the last paragraph. Strip trailing lines that look like
  // "Key: value" until something that does not.
  while (kept.length && kept[kept.length - 1].trim() === '') kept.pop();
  let end = kept.length;
  let start = end;
  while (start > 0 && kept[start - 1].trim() !== '' && TRAILER_LINE.test(kept[start - 1].trim())) start -= 1;
  const paragraphStart = start === 0 || kept[start - 1].trim() === '';
  if (start < end && paragraphStart) {
    for (const t of kept.slice(start, end)) trailers.push(t.trim());
    kept.length = start;
  }
  return { text: kept.join('\n').trim(), breaking, trailers };
}

// ---------------------------------------------------------------- files

const LOCKFILES = new Set([
  'package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lockb', 'bun.lock',
  'cargo.lock', 'poetry.lock', 'pipfile.lock', 'uv.lock', 'gemfile.lock', 'composer.lock', 'go.sum',
  'flake.lock', 'pubspec.lock', 'podfile.lock', 'mix.lock', 'packages.lock.json',
]);
const MANIFESTS = new Set([
  'package.json', 'cargo.toml', 'pyproject.toml', 'requirements.txt', 'gemfile', 'composer.json', 'go.mod',
  'pom.xml', 'build.gradle', 'build.gradle.kts', 'pubspec.yaml', 'podfile', 'mix.exs', 'pipfile',
]);

/** @param {string} p */
function base(p) {
  const parts = p.replace(/\\/g, '/').split('/');
  return parts[parts.length - 1].toLowerCase();
}

/** @param {string} p */
export function isLockfile(p) { return LOCKFILES.has(base(p)); }

/** @param {string} p */
export function isDocFile(p) {
  const n = p.replace(/\\/g, '/').toLowerCase();
  return /(^|\/)(docs?|documentation)\//.test(n)
    || /\.(md|mdx|markdown|rst|adoc|txt)$/.test(n)
    || /(^|\/)(license|licence|authors|contributors|notice|copying)(\.\w+)?$/.test(n);
}

/** @param {string} p */
export function isTestFile(p) {
  const n = p.replace(/\\/g, '/').toLowerCase();
  return /(^|\/)(tests?|__tests__|spec|specs|__mocks__|fixtures|e2e)\//.test(n)
    || /\.(test|spec)\.[a-z0-9]+$/.test(n)
    || /(^|\/)test_[^/]+\.py$/.test(n)
    || /_test\.(go|py|rb|exs)$/.test(n);
}

/** @param {string} p */
export function isCiFile(p) {
  const n = p.replace(/\\/g, '/').toLowerCase();
  return /^\.github\/(workflows|actions)\//.test(n)
    || /^\.circleci\//.test(n)
    || /(^|\/)(\.travis\.yml|appveyor\.yml|\.gitlab-ci\.yml|azure-pipelines\.yml|jenkinsfile|\.drone\.yml|bitbucket-pipelines\.yml|codecov\.yml|\.codecov\.yml)$/.test(n)
    || /^\.github\/(dependabot\.yml|renovate\.json|codeql)/.test(n);
}

/** @param {string} p */
export function isDepsFile(p) { return isLockfile(p) || MANIFESTS.has(base(p)); }

/**
 * Category of a commit by the files it touched.
 * @param {{ path: string }[]} files
 * @returns {'docs'|'test'|'ci'|'lockfile'|'deps'|'source'|'empty'}
 */
export function fileCategory(files) {
  if (!files.length) return 'empty';
  const paths = files.map((f) => f.path);
  if (paths.every(isLockfile)) return 'lockfile';
  if (paths.every(isDocFile)) return 'docs';
  if (paths.every(isTestFile)) return 'test';
  if (paths.every(isCiFile)) return 'ci';
  if (paths.every(isDepsFile)) return 'deps';
  return 'source';
}

// ---------------------------------------------------------------- keywords

/** Ordered keyword rules. First verb of the subject is checked first. */
const KEYWORD_RULES = [
  { id: 'kw-security', type: 'security', re: /\b(security|cve-\d{4}-\d+|vulnerab\w*|xss|csrf|ssrf|sql injection|rce|sanitiz\w*|exploit)\b/i },
  { id: 'kw-deprecate', type: 'deprecate', re: /\bdeprecat\w*/i },
  { id: 'kw-remove', type: 'remove', re: /\b(remove[sd]?|removing|delete[sd]?|drop(s|ped)?\s+support|drop(s|ped)?)\b/i },
  { id: 'kw-deps', type: 'deps', re: /\b(bump(s|ed)?|upgrade[sd]?|update[sd]?)\b.*\b(dep(endenc(y|ies))?s?|devdep\w*|from \S+ to|to v?\d+(\.\d+)*)\b/i },
  { id: 'kw-fix', type: 'fix', re: /\b(fix(e[sd]|ing)?|bug(fix)?s?|crash(es|ed)?|regression|hotfix|patch(ed)?|resolve[sd]?|correct(s|ed)?|prevent(s|ed)?|broken|typo in (output|error|message))\b/i },
  { id: 'kw-perf', type: 'perf', re: /\b(perf|performance|faster|speed(s|ed)? up|optimi[sz](e[sd]?|ation)|reduce[sd]? (memory|allocations|latency))\b/i },
  { id: 'kw-feat', type: 'feat', re: /\b(add(s|ed|ing)?|new|introduce[sd]?|implement(s|ed)?|support(s|ed)?|allow(s|ed)?|enable[sd]?|expose[sd]?|create[sd]?)\b/i },
  { id: 'kw-refactor', type: 'refactor', re: /\b(refactor\w*|clean ?up|cleanup|rename[sd]?|restructure[sd]?|reorgani[sz]e[sd]?|tidy|simplif(y|ied|ies)|extract(ed)?|move[sd]?)\b/i },
  { id: 'kw-docs', type: 'docs', re: /\b(docs?|readme|documentation|changelog|jsdoc|typo|comments?)\b/i },
  { id: 'kw-test', type: 'test', re: /\b(tests?|specs?|coverage|testing)\b/i },
  { id: 'kw-ci', type: 'ci', re: /\b(ci|workflow|github actions?|travis|appveyor|pipeline)\b/i },
  { id: 'kw-style', type: 'style', re: /\b(format(ting|ted)?|prettier|eslint --fix|lint(ing)? fix(es)?|whitespace|indent(ation)?)\b/i },
  { id: 'kw-change', type: 'change', re: /\b(change[sd]?|update[sd]?|improve[sd]?|make[s]?|use[sd]?|switch(es|ed)?|replace[sd]?|tweak(s|ed)?|adjust(s|ed)?|rework(s|ed)?)\b/i },
];

/** Leading verbs that strongly mark a type when they open the subject. */
const LEADING_VERBS = [
  [/^(fix(e[sd])?|hotfix|resolve[sd]?|correct(s|ed)?|prevent(s|ed)?)\b/i, 'fix'],
  [/^(add(s|ed)?|introduce[sd]?|implement(s|ed)?|support(s|ed)?|allow(s|ed)?|enable[sd]?|expose[sd]?|new)\b/i, 'feat'],
  [/^(remove[sd]?|delete[sd]?|drop(s|ped)?)\b/i, 'remove'],
  [/^deprecat\w*/i, 'deprecate'],
  [/^(refactor\w*|clean ?up|rename[sd]?|restructure[sd]?|simplif\w*|extract(ed)?|move[sd]?)\b/i, 'refactor'],
  [/^(docs?|document(s|ed)?)\b/i, 'docs'],
  [/^(test(s|ed)?)\b/i, 'test'],
  [/^(bump(s|ed)?|upgrade[sd]?)\b/i, 'deps'],
  [/^(optimi[sz]e[sd]?|speed up)\b/i, 'perf'],
  [/^(format(ted)?|lint)\b/i, 'style'],
  [/^(update[sd]?|change[sd]?|improve[sd]?|enhance[sd]?|polish(es|ed)?|make[s]?|use[sd]?|switch(es|ed)?|replace[sd]?|tweak(s|ed)?|rework(s|ed)?|adjust(s|ed)?)\b/i, 'change'],
];

/** PR label -> type. Matching is case-insensitive and on whole label text. */
export const LABEL_TYPES = [
  [/^(security|vulnerability)$/i, 'security'],
  [/^(breaking|breaking[ -]change|semver[:-]major|major)$/i, 'breaking'],
  [/^(bug|bugfix|fix|type:\s*bug|kind\/bug|regression)$/i, 'fix'],
  [/^(feature|enhancement|feat|type:\s*feature|kind\/feature|new feature|semver[:-]minor)$/i, 'feat'],
  [/^(deprecation|deprecated)$/i, 'deprecate'],
  [/^(performance|perf)$/i, 'perf'],
  [/^(documentation|docs)$/i, 'docs'],
  [/^(dependencies|deps)$/i, 'deps'],
  [/^(refactor|refactoring|internal|chore)$/i, 'refactor'],
  [/^(tests?|testing)$/i, 'test'],
  [/^(ci|github_actions|github-actions)$/i, 'ci'],
];

/**
 * @typedef {object} Classification
 * @property {string} type          Conventional-style type (feat, fix, docs, change, ...).
 * @property {string|null} scope
 * @property {boolean} breaking
 * @property {string|null} breakingNote
 * @property {string} description
 * @property {'high'|'medium'|'low'} confidence
 * @property {'conventional'|'pr-title'|'labels'|'files'|'keywords'|'fallback'} source
 * @property {string[]} reasons     Rule ids that decided this, see docs/rules.md.
 */

/**
 * @param {{ subject: string, body: string, files: { path: string }[] }} commit
 * @param {{ title?: string, labels?: string[] }|null} [pr]
 * @returns {Classification}
 */
export function classify(commit, pr = null) {
  const { breaking: footerBreaking } = splitBody(commit.body || '');
  const reasons = [];
  const subject = stripPrRef(commit.subject);

  const conv = parseConventional(subject);
  if (conv) {
    const type = normalizeType(conv.type);
    const breaking = conv.bang || Boolean(footerBreaking);
    reasons.push('conventional');
    if (breaking) reasons.push(conv.bang ? 'breaking-bang' : 'breaking-footer');
    return {
      type,
      scope: conv.scope,
      breaking,
      breakingNote: footerBreaking,
      description: conv.description,
      confidence: 'high',
      source: 'conventional',
      reasons,
    };
  }

  // A conventional PR title is the next best thing (squash merges often keep
  // the PR title while individual commits stay messy).
  if (pr && pr.title) {
    const prConv = parseConventional(stripPrRef(pr.title));
    if (prConv) {
      const breaking = prConv.bang || Boolean(footerBreaking) || hasBreakingLabel(pr.labels || []);
      reasons.push('pr-title-conventional');
      return {
        type: normalizeType(prConv.type),
        scope: prConv.scope,
        breaking,
        breakingNote: footerBreaking,
        description: prConv.description,
        confidence: 'high',
        source: 'pr-title',
        reasons,
      };
    }
  }

  const revert = /^Revert\s+"(.+)"\s*$/.exec(subject);
  if (revert) {
    reasons.push('revert-subject');
    const inner = parseConventional(revert[1]);
    return {
      type: 'revert',
      scope: inner ? inner.scope : null,
      breaking: Boolean(footerBreaking),
      breakingNote: footerBreaking,
      description: `revert "${inner ? inner.description : revert[1]}"`,
      confidence: 'high',
      source: 'keywords',
      reasons,
    };
  }

  const description = pr && pr.title ? stripPrRef(pr.title) : subject;
  const keywordBreaking = /\bBREAKING\b/.test(`${commit.subject}\n${commit.body}`);
  const labelInfo = pr && pr.labels ? typeFromLabels(pr.labels) : { type: null, breaking: false };
  const breaking = Boolean(footerBreaking) || keywordBreaking || labelInfo.breaking;
  if (footerBreaking) reasons.push('breaking-footer');
  else if (keywordBreaking) reasons.push('breaking-keyword');
  if (labelInfo.breaking) reasons.push('label-breaking');

  // Files that are all docs, tests, CI or dependency manifests settle it.
  const cat = fileCategory(commit.files || []);
  if (cat === 'docs' || cat === 'test' || cat === 'ci') {
    reasons.push(`files-${cat}`);
    return { type: cat, scope: null, breaking, breakingNote: footerBreaking, description, confidence: 'high', source: 'files', reasons };
  }
  if (cat === 'deps' || cat === 'lockfile') {
    reasons.push(`files-${cat}`);
    return { type: 'deps', scope: 'deps', breaking, breakingNote: footerBreaking, description, confidence: 'high', source: 'files', reasons };
  }

  if (labelInfo.type) {
    reasons.push(`label-${labelInfo.type}`);
    return { type: labelInfo.type, scope: null, breaking, breakingNote: footerBreaking, description, confidence: 'high', source: 'labels', reasons };
  }

  for (const [re, type] of LEADING_VERBS) {
    if (re.test(description)) {
      // A leading "Add" with only test files was caught above; with mixed
      // files it is a real change.
      reasons.push(`lead-${type}`);
      return { type, scope: null, breaking, breakingNote: footerBreaking, description, confidence: 'medium', source: 'keywords', reasons };
    }
  }

  for (const rule of KEYWORD_RULES) {
    if (rule.re.test(description)) {
      reasons.push(rule.id);
      return { type: rule.type, scope: null, breaking, breakingNote: footerBreaking, description, confidence: 'low', source: 'keywords', reasons };
    }
  }

  reasons.push('fallback-source');
  return { type: 'change', scope: null, breaking, breakingNote: footerBreaking, description, confidence: 'low', source: 'fallback', reasons };
}

/** Map common aliases onto the core types. @param {string} t */
export function normalizeType(t) {
  const x = t.toLowerCase();
  const alias = {
    feature: 'feat', features: 'feat', bugfix: 'fix', hotfix: 'fix', doc: 'docs', tests: 'test',
    performance: 'perf', dep: 'deps', deprecation: 'deprecate', deprecated: 'deprecate',
    removed: 'remove', removal: 'remove', sec: 'security', reverts: 'revert', chores: 'chore',
  };
  return alias[/** @type {keyof typeof alias} */ (x)] || x;
}

/** @param {string[]} labels */
function hasBreakingLabel(labels) {
  return labels.some((l) => /^(breaking|breaking[ -]change|semver[:-]major|major)$/i.test(l.trim()));
}

/** @param {string[]} labels @returns {{ type: string|null, breaking: boolean }} */
export function typeFromLabels(labels) {
  let breaking = false;
  /** @type {string|null} */
  let type = null;
  for (const label of labels) {
    for (const [re, t] of LABEL_TYPES) {
      if (/** @type {RegExp} */ (re).test(label.trim())) {
        if (t === 'breaking') breaking = true;
        else if (!type) type = /** @type {string} */ (t);
      }
    }
  }
  return { type, breaking };
}

/** Remove a trailing "(#123)" PR reference from a subject. @param {string} s */
export function stripPrRef(s) {
  return s.replace(/\s*\(#\d+\)\s*$/, '').trim();
}

/** @param {string} s @returns {number|null} */
export function prRefOf(s) {
  const m = /\(#(\d+)\)\s*$/.exec(s);
  return m ? Number(m[1]) : null;
}

/**
 * Section a classified commit lands in.
 * @param {Classification} c
 * @param {string[]} visibleTypes
 * @returns {string|null} null when the type is hidden.
 */
export function sectionFor(c, visibleTypes) {
  if (c.type === 'remove') return 'Removed';
  if (c.type === 'deprecate') return 'Deprecated';
  if (c.type === 'security') return 'Security';
  if (c.type === 'fix' && (c.scope === 'security' || /\b(security|vulnerab\w*|cve-\d{4}-\d+|xss|csrf|ssrf)\b/i.test(c.description))) return 'Security';
  if (c.breaking) return c.type === 'feat' ? 'Added' : c.type === 'fix' ? 'Fixed' : 'Changed';
  if (!visibleTypes.includes(c.type)) return null;
  const s = TYPE_SECTION[/** @type {keyof typeof TYPE_SECTION} */ (c.type)];
  return s || 'Changed';
}
