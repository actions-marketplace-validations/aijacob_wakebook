# Rules

Every decision wakebook makes has a rule id. Classification ids show up in each
entry's `reasons` list in `--json`. Noise filter ids show up as the `reason` of a
dropped commit. Lint ids show up as the `rule` of a finding.

- [How a commit is classified](#how-a-commit-is-classified)
- [Classification rules](#classification-rules)
- [Sections](#sections)
- [Noise filters](#noise-filters)
- [Pull request matching](#pull-request-matching)
- [Next version](#next-version)
- [Highlights](#highlights)
- [Post lint rules](#post-lint-rules)
- [Commit lint rules](#commit-lint-rules)

## How a commit is classified

wakebook tries these in order and stops at the first that applies:

1. The subject is a Conventional Commit. Confidence: high.
2. The pull request title is a Conventional Commit. Confidence: high.
3. The subject is a `Revert "..."` line. Confidence: high.
4. Every file the commit touched is docs, tests, CI or dependency manifests. Confidence: high.
5. The pull request has a label wakebook knows. Confidence: high.
6. The subject opens with a verb wakebook knows. Confidence: medium.
7. A keyword appears anywhere in the subject. Confidence: low.
8. Nothing matched. The commit is a generic change. Confidence: low.

Entries with low confidence get `needsReview: true` in the JSON. The agent skill
checks each of them with `git show` before it writes about them.

When PR data is available, the PR title replaces a messy commit subject for steps 6
to 8, so `wip` in a PR titled `Add streaming parser` is classified as a feature.

## Classification rules

### conventional

Subject matches `type(scope)!: description`. Type aliases are normalized:
`feature` to `feat`, `bugfix` and `hotfix` to `fix`, `doc` to `docs`, `dep` to
`deps`, `deprecation` to `deprecate`, `removal` to `remove`.

```text
feat(upload): add --dry-run flag (#12)      -> feat, scope upload, PR 12
```

### breaking-bang, breaking-footer, breaking-keyword, label-breaking

A commit is breaking when the type has `!`, the body has a `BREAKING CHANGE:` or
`BREAKING-CHANGE:` footer, a non-conventional message contains the word `BREAKING`
in capitals, or the PR has a `breaking`, `breaking change` or `semver:major` label.
The footer text becomes `breakingNote` and is printed under the changelog entry.

```text
feat(auth)!: require tokens from env only

BREAKING CHANGE: the --token flag is gone. Set ACME_TOKEN instead.
```

### pr-title-conventional

The commit subject is not conventional, but its PR title is. The PR title decides
the type and scope.

```text
commit: wip
PR #40: feat(api): add batch endpoint       -> feat, scope api
```

### revert-subject

A `Revert "..."` subject whose original commit is outside the range (inside the
range, the pair is dropped by the `revert-pair` filter).

```text
Revert "feat: add cache"                    -> revert, Changed
```

### files-docs, files-test, files-ci, files-deps, files-lockfile

Every path in the commit belongs to one group. Files win over keywords, so
`Add tests for parser` touching only `test/` is a test commit, not a feature.

| Group | Paths |
| --- | --- |
| docs | `docs/`, `doc/`, `*.md`, `*.mdx`, `*.rst`, `*.adoc`, `*.txt`, `LICENSE`, `AUTHORS`, `CONTRIBUTORS`, `NOTICE` |
| test | `test/`, `tests/`, `__tests__/`, `spec/`, `fixtures/`, `e2e/`, `*.test.*`, `*.spec.*`, `test_*.py`, `*_test.go` |
| ci | `.github/workflows/`, `.github/actions/`, `.circleci/`, `.travis.yml`, `.gitlab-ci.yml`, `azure-pipelines.yml`, `appveyor.yml`, `Jenkinsfile`, `.github/dependabot.yml` |
| deps | `package.json`, `Cargo.toml`, `pyproject.toml`, `requirements.txt`, `go.mod`, `Gemfile`, `composer.json` and the lockfiles below |
| lockfile | `package-lock.json`, `yarn.lock`, `pnpm-lock.yaml`, `bun.lock`, `bun.lockb`, `Cargo.lock`, `poetry.lock`, `uv.lock`, `Pipfile.lock`, `Gemfile.lock`, `composer.lock`, `go.sum`, `flake.lock` |

```text
Update README          (README.md)          -> docs
Bump lodash to 4.17.21 (package.json, lock) -> deps
```

### label-fix, label-feat, label-security, label-deprecate, label-perf, label-docs, label-deps, label-refactor, label-test, label-ci

PR labels, matched case-insensitively on the whole label.

| Type | Labels |
| --- | --- |
| security | `security`, `vulnerability` |
| fix | `bug`, `bugfix`, `fix`, `regression`, `type: bug`, `kind/bug` |
| feat | `feature`, `enhancement`, `feat`, `new feature`, `semver:minor`, `type: feature`, `kind/feature` |
| deprecate | `deprecation`, `deprecated` |
| perf | `performance`, `perf` |
| docs | `documentation`, `docs` |
| deps | `dependencies`, `deps` |
| refactor | `refactor`, `refactoring`, `internal`, `chore` |
| test | `test`, `tests`, `testing` |
| ci | `ci`, `github_actions` |

```text
"Something vague" with label "bug"          -> fix
```

### lead-*

The first word of the subject. Past tense and third person are accepted.

| Rule | Leading words |
| --- | --- |
| lead-fix | fix, fixed, fixes, hotfix, resolve, correct, prevent |
| lead-feat | add, added, introduce, implement, support, allow, enable, expose, new |
| lead-remove | remove, delete, drop |
| lead-deprecate | deprecate |
| lead-refactor | refactor, clean up, rename, restructure, simplify, extract, move |
| lead-docs | doc, docs, document |
| lead-test | test, tests, tested |
| lead-deps | bump, upgrade |
| lead-perf | optimize, speed up |
| lead-style | format, lint |
| lead-change | update, change, improve, enhance, polish, make, use, switch, replace, tweak, rework, adjust |

```text
Fixed crash when config file is missing     -> fix (written as "Fix crash when ...")
```

### kw-*

A keyword anywhere in the subject, checked in this order: `kw-security`,
`kw-deprecate`, `kw-remove`, `kw-deps`, `kw-fix`, `kw-perf`, `kw-feat`,
`kw-refactor`, `kw-docs`, `kw-test`, `kw-ci`, `kw-style`, `kw-change`.

```text
Parser now handles the crash on BOM input   -> fix (kw-fix, low confidence)
```

### fallback-source

Nothing matched. The commit is listed under Changed and marked for review.

```text
Streaming parser                            -> change, needsReview
```

## Sections

| Section | Gets |
| --- | --- |
| Added | `feat` |
| Changed | `perf`, `revert`, generic changes, and breaking changes of any other type |
| Deprecated | `deprecate` |
| Removed | `remove` |
| Fixed | `fix` |
| Security | `security`, and `fix` with scope `security` or a security keyword (CVE id, vulnerability, XSS, CSRF, SSRF) |

`docs`, `test`, `ci`, `build`, `chore`, `style`, `refactor` and `deps` are hidden
unless `changelog.includeTypes` lists them. Hidden commits stay in the JSON under
`hidden`. A breaking change is always shown, whatever its type.

Descriptions are cleaned up: a trailing `(#12)` becomes a PR link, a leading past
tense verb becomes the imperative (`Fixed` to `Fix`), the first letter is
capitalized and a trailing full stop is removed. A scope that repeats the section
name (`fix(security)` under Security) is not printed twice.

## Noise filters

Each filter can be turned off in `filters` in the config.

### merge

Commits with more than one parent.

```text
Merge pull request #7 from devpatel/feature/stream   -> dropped
```

### revert-pair, reverted-in-range

A commit and the commit that reverts it, when both are in the range, cancel out.
A revert of a revert brings the first change back.

```text
Use new cache backend                         -> dropped (reverted-in-range)
Revert "Use new cache backend"                -> dropped (revert-pair)
```

### bot-author

Author name or email contains `[bot]` or one of: dependabot, renovate,
github-actions, greenkeeper, snyk-bot, semantic-release-bot, release-please,
allcontributors, imgbot, pre-commit-ci, mergify, copilot-swe-agent. Add more in
`bots`. Bots are also never listed as contributors.

### release-commit

Version bump commits such as `1.2.3`, `v1.2.3`, `Release 1.2.3`,
`chore(release): 1.2.3`, with or without a trailing PR number.

### empty

Commits that change no files.

### lockfile-only

Every changed file is a lockfile.

```text
regenerate lockfile   (package-lock.json)   -> dropped
```

### formatting-only

`style:` commits, and commits whose subject mentions formatting (format,
prettier, whitespace, indentation, lint fix) and whose diff is empty once
whitespace is ignored. Only commits with such a subject are diffed, so long
histories stay fast.

### vague-message

Subjects that say nothing and have no body: `wip`, `misc`, `minor`, `update`,
`fix`, `changes`, `tweaks`, `cleanup`, `stuff`, `tmp`, `oops`, `typo`,
`address review comments`, `apply suggestions from code review`, a bare number
or punctuation.

### Trailers

Not a filter, but always on: `Co-authored-by`, `Signed-off-by`, `Reviewed-by`,
any other `Key: value` lines in the last paragraph of the body, and
`Generated with ...` lines are removed from the body before it is used.
`BREAKING CHANGE:` is read first and kept as the breaking note.

## Pull request matching

Without a token, wakebook still finds PR numbers in two places:

1. Squash merges: a trailing `(#123)` in the subject.
2. Merge commits: `Merge pull request #123 from ...`. Every commit the merge
   brought in is linked to #123, and the first body line of the merge commit is
   used as the PR title.

With a token (`--token`, `GITHUB_TOKEN` or `GH_TOKEN`), wakebook also fetches each
PR's title, labels and author, and looks up the PR for commits that carry no
number (rebase merges). Lookups stop at `github.maxLookups` (default 60).

Commits from one PR that are not Conventional Commits collapse into a single
changelog entry, the one with the strongest type (breaking, security, feature,
removal, deprecation, fix, performance, other).

## Next version

The current version is the last version tag. With `--tag-prefix`, only tags
with that prefix count, which is how monorepos keep one version per package.

| Changes since the last tag | 1.x and up | 0.x (`zeroMajor: "shift"`, the default) |
| --- | --- | --- |
| Any breaking change | major | minor |
| Any feature | minor | patch |
| Anything else in the changelog | patch | patch |
| Nothing in the changelog | no release | no release |

- `zeroMajor: "semver"` applies the 1.x column to 0.x as well.
- wakebook never suggests 1.0.0 on its own. Go to 1.0.0 with `--release-as 1.0.0`.
- A prerelease (`2.0.0-beta.3`) bumps its counter (`2.0.0-beta.4`).
- With no version tag, the first release is the `package.json` version, or 0.1.0
  when there is none (or it is 0.0.0).
- When the range ends at an existing tag, that tag is the version, and a
  mismatch with the suggested bump is reported in `warnings`.
- The new tag keeps the style of the old one: `v1.2.0` leads to `v1.3.0`,
  `1.2.0` to `1.3.0`, `pkg@1.2.0` to `pkg@1.3.0`.

## Highlights

Release notes, LinkedIn posts and X posts lead with the entries that score
highest. The score is the type (security 60, feature 50, removal 45,
deprecation 44, fix 40, performance 30, anything else 10), plus 100 for a breaking
change, 2 for a scope, 3 for a known PR, 2 for high confidence, minus 5 for low
confidence, plus up to 8 for the size of the change (log2 of lines touched).
Ties keep the newest first. `release.highlights` sets how many lead the release
notes (default 3).

## Post lint rules

Used by `wakebook post` on its own templates and by `wakebook lint-post` on drafts
you or the agent skill wrote. Severity is in brackets.

### post-length [error]

X: 280 characters, counted the way X counts them (every link is 23, emoji are 2,
CJK characters are 2). Bluesky: 300 graphemes, links as written. LinkedIn: 3000
characters.

```text
x: 291 characters as X counts them; the limit is 280
```

### thread-length [error]

An X or Bluesky thread has more than `posts.x.maxThread` posts (default 5).
Threads are written as posts separated by a line containing only `---`.

### linkedin-words [error]

LinkedIn post outside 120 to 220 words. Links are not counted as words.

### link-count [error, warn]

LinkedIn: more than one link is an error, no link is a warning.

### hook-line [warn]

LinkedIn: the first line is longer than 150 characters, empty, or is a link.
LinkedIn shows roughly the first two lines before "see more".

### change-count [warn]

LinkedIn: fewer than 3 or more than 5 list items.

### em-dash [error]

The post contains an em dash (U+2014).

```text
wakebook 1.0 is out [em dash] changelogs from git   -> error
wakebook 1.0 is out: changelogs from git            -> clean
```

### en-dash-as-dash [warn], double-hyphen-dash [warn]

An en dash or ` -- ` between spaces, used as a sentence dash.

### banned-phrase [error]

A phrase from the banned list, matched as whole words, case-insensitive. Defaults:
excited to announce, thrilled to announce, delighted to announce, proud to
announce, game-changer, game changer, revolutionize, revolutionizes,
revolutionizing, unleash, unleashes, unleashing, supercharge, cutting-edge,
next-level, best-in-class, world-class, seamless, seamlessly, look no further,
in today's fast-paced, unlock the power, take it to the next level. Change the list
with `posts.bannedPhrases`, `posts.extraBannedPhrases` and `posts.allowPhrases`.

```text
We are excited to announce v2   -> banned phrase "excited to announce"
```

### hashtags [error]

More than `posts.maxHashtags` hashtags (default 3).

### emoji-wall [error, warn]

Three or more emoji in a row is an error. More than five emoji in one post is a
warning.

### placeholder [error]

`TODO`, `TBD`, `FIXME`, `lorem ipsum`, `{{`, `}}` or `[insert`.

### exclamation [warn]

More than two exclamation marks.

## Commit lint rules

`wakebook lint-commits` skips merge commits, `Revert "..."` commits and bot commits.

### conventional-format [error]

The subject is not `type(scope): description`. The finding suggests a fixed
subject using the classifier, or asks for a real description when the subject is
vague.

```text
Fixed crash when config file is missing
try: fix: crash when config file is missing

wip
-> does not say what changed; describe the change
```

### subject-empty [error]

Nothing after the colon.

### type-enum [error]

The type is not in `lint.types`. The suggestion uses the closest allowed type.

```text
feta: add cheese
try: feat: add cheese
```

### type-case [warn]

The type has capital letters: `Feat: add x`.

### scope-enum [error]

`lint.scopes` is set and the scope is not in it.

### subject-case [warn]

The description starts with a capital letter: `feat: Add x`.

### subject-full-stop [warn]

The description ends with a full stop.

### header-length [warn, error]

Longer than `lint.headerMaxLength` (default 72) is a warning. Longer than
`lint.headerHardLength` (default 100) is an error.

### fixup-commit [warn]

`fixup!`, `squash!` or `amend!` commits that should be squashed before merging.
