<p align="center">
  <img src="assets/logo.svg" width="96" height="96" alt="wakebook logo">
</p>

<h1 align="center">wakebook</h1>

<p align="center"><strong>Ship the code, then ship the story.</strong></p>

<p align="center">
  <a href="https://github.com/aijacob/wakebook/actions/workflows/ci.yml"><img src="https://github.com/aijacob/wakebook/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://www.npmjs.com/package/wakebook"><img src="https://img.shields.io/npm/v/wakebook" alt="npm"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
</p>

wakebook turns a repository's git history into a `CHANGELOG.md`, GitHub release
notes, a suggested next version and launch posts for LinkedIn, X and Bluesky. It
works on messy histories, not only on Conventional Commits.

It comes in four forms that share one core: a CLI, an agent skill, a Claude Code
plugin and a GitHub Action.

![wakebook run on the expressjs/express repository for the v5.3.0 release](assets/hero.png)

<sub>Real output: `wakebook --to v5.3.0` in a clone of expressjs/express. Markdown links are shortened and the release notes and LinkedIn post are cut from the image.</sub>

## Quick start

In any git repository, with Node 20 or later:

```sh
npx wakebook                         # preview everything since the last tag
npx wakebook changelog --write       # update CHANGELOG.md
npx wakebook post --channel x        # a post that fits in 280 characters
```

Nothing is written, published or posted unless you ask for it.

## What it does

| | |
| --- | --- |
| **Reads any history** | Uses Conventional Commits when they are there. Otherwise classifies each commit from PR labels, the verb it starts with, keywords, and the files it touched (docs only, tests only, CI only, dependencies only). Unsure calls are marked `needsReview` in the JSON. |
| **Drops noise** | Merge commits, commit and revert pairs that cancel out, bot commits (dependabot, renovate, github-actions), release commits, formatting-only and lockfile-only commits, `wip` and `address review comments`, and trailers such as `Co-authored-by` and `Signed-off-by`. Every filter can be turned off. |
| **Writes the changelog** | [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) sections (Added, Changed, Deprecated, Removed, Fixed, Security), newest first, with compare links. `--write` replaces only the section it generates and leaves older sections untouched. |
| **Suggests the next version** | Semver from breaking changes and features, with 0.x rules. Writes it to `package.json` and plugin manifests only with `--bump`. |
| **Writes release notes** | Highlights first, then the grouped list, then contributors with GitHub handles and no bots. `--draft` creates a GitHub draft release. It never publishes. |
| **Writes launch posts** | LinkedIn, X (single post or thread), Bluesky and a README block, each checked against its channel's limits and your banned phrases. |
| **Lints commits** | Checks commit messages against Conventional Commits and suggests a fixed subject for each failure. Works as a PR check. |

## Install

### CLI

```sh
npx wakebook --help        # run without installing
npm install -g wakebook    # or install it
```

Requires Node 20 or later and git on your `PATH`. No runtime dependencies. The same
commands work in PowerShell, cmd, bash and zsh.

### Agent skill

Copy `skills/wakebook/` into your agent's skills folder.

```powershell
# Windows (PowerShell)
git clone https://github.com/aijacob/wakebook.git
Copy-Item -Recurse wakebook\skills\wakebook "$HOME\.claude\skills\wakebook"
```

```sh
# macOS and Linux
git clone https://github.com/aijacob/wakebook.git
cp -r wakebook/skills/wakebook ~/.claude/skills/wakebook
```

The skill runs the CLI with `npx -y wakebook@latest`.

### Claude Code plugin

```text
/plugin marketplace add aijacob/wakebook
/plugin install wakebook@wakebook
```

The plugin adds the skill and two slash commands:

| Command | What it does |
| --- | --- |
| `/wakebook:wakebook` | Preview everything: version, changelog, release notes, entries that need review |
| `/wakebook:wakebook-post [linkedin\|x\|bluesky\|readme] [--thread]` | Write launch posts in your voice from `.wakebook/voice.md` and lint them until they pass |

### GitHub Action

Draft release notes whenever you push a version tag:

```yaml
# .github/workflows/release-notes.yml
name: Release notes
on:
  push:
    tags: ['v*']
permissions:
  contents: write
jobs:
  draft:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
        with:
          fetch-depth: 0          # wakebook needs the tags and history
      - uses: aijacob/wakebook@v0.1.0
```

Lint commit messages on pull requests, with one comment that is edited in place on
every push instead of a new comment each time:

```yaml
# .github/workflows/commit-lint.yml
name: Commit lint
on: pull_request
permissions:
  contents: read
  pull-requests: write
jobs:
  lint:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
        with:
          fetch-depth: 0
      - uses: aijacob/wakebook@v0.1.0
        with:
          lint-commits: 'true'
```

| Input | Default | What it does |
| --- | --- | --- |
| `mode` | `auto` | `release` on tag pushes, `lint-commits` on PRs when `lint-commits` is true, `preview` otherwise |
| `github-token` | `${{ github.token }}` | Needs `contents: write` for drafts and `pull-requests: write` for comments |
| `from`, `to`, `since` | | Range overrides. Default: previous tag to the pushed tag, or PR base to head |
| `path`, `tag-prefix` | | Monorepo package path and tag prefix |
| `config` | `wakebook.config.json` | Config file path |
| `draft-release` | `true` | Create or update a draft release on tag pushes. Published releases are left alone |
| `lint-commits` | `false` | Lint commit messages on pull requests |
| `comment` | `true` | Post the lint result as a PR comment that updates in place |
| `fail-on` | `error` | Fail the step at this lint level: `error`, `warn`, `info` or `none` |

Outputs: `version`, `bump`, `notes-file`, `release-url`, `findings`. Every run also
writes its result to the job summary. The Action uses the Node that GitHub-hosted
runners already have; on a self-hosted runner without Node 20, add
`actions/setup-node` first.

## Commands

| Command | What it does |
| --- | --- |
| `wakebook` | Preview everything: version, changelog section, release notes, LinkedIn and X posts with lint results |
| `wakebook changelog` | Print the new CHANGELOG section. `--write` updates the file. `--release-as 1.0.0` names the version |
| `wakebook version` | Print the suggested next version. `--bump` writes it to manifest files |
| `wakebook release` | Print release notes. `--draft` creates or updates a GitHub draft release after you confirm, or with `--yes` |
| `wakebook post --channel <c>` | Print a post for `linkedin`, `x`, `bluesky` or `readme` and lint it. `--thread` for X and Bluesky threads |
| `wakebook lint-post <file> --channel <c>` | Lint a post you wrote. Use `-` to read stdin |
| `wakebook lint-commits` | Check commits against Conventional Commits |
| `wakebook init` | Write `wakebook.config.json` and `.wakebook/voice.md` |

Range options for every command: `--from <ref>`, `--to <ref>`, `--since <date>`,
`--path <dir>`, `--tag-prefix <prefix>`. The default range is the last version tag
to HEAD. When HEAD is a version tag, the range is the previous tag to that tag.

Output options: `--json`, `--md`, `--no-color`, `--fail-on error|warn|info|none`,
`-C <dir>`.

Exit codes: `0` clean, `1` lint findings at or above `--fail-on`, `2` tool error.
`changelog`, `version`, `release` and the preview always exit 0 when they run.

## Sample changelog

Real output for expressjs/express 4.18.0, a release written before the project used
Conventional Commits. Each entry was placed from the verb its subject opens with.
The one wakebook could not place ("Ignore Object.prototype values") is filed under
Changed and marked `needsReview` in the JSON.

```sh
npx wakebook changelog --from 4.17.3 --to 4.18.0
```

```markdown
## [4.18.0] - 2022-04-04

### Added

- Allow options without filename in res.download ([03dc367](https://github.com/expressjs/express/commit/03dc3671874b214f67dacaca90f39a1c389f822e))
- Add "root" option to res.download ([0def9bb](https://github.com/expressjs/express/commit/0def9bb659557df1bd659411a1a6f2c5b8b9d893))
- Support proper 205 responses using res.send ([87279c0](https://github.com/expressjs/express/commit/87279c08aa46d178fe6f2e235d2345f17d6b5a37))

### Changed

- Use http-errors for res.format error ([a107702](https://github.com/expressjs/express/commit/a10770286e7420c5a56ed3cc0b6add2c028ae56e))
- Ignore Object.prototype values in settings through app.set/app.get ([c17fe05](https://github.com/expressjs/express/commit/c17fe058613dc7dfb7779fbe68a9738a108fe408))

### Deprecated

- Deprecate string and non-integer arguments to res.status ([4847d0e](https://github.com/expressjs/express/commit/4847d0efa123fae8f12a2c1b88f7e1a87a5f145a))

### Fixed

- Fix handling very large stacks of sync middleware ([708ac4c](https://github.com/expressjs/express/commit/708ac4cdf5cd0a658d62490a9f4d78d3e1ec6612))
- Fix behavior of null/undefined as "maxAge" in res.cookie ([5855339](https://github.com/expressjs/express/commit/5855339455a7f60774bef4166829e742a5056fa8))

[4.18.0]: https://github.com/expressjs/express/compare/4.17.3...4.18.0
```

This repository's own [CHANGELOG.md](CHANGELOG.md) is generated by wakebook.

## Sample posts

Template posts for wakebook's own first release. The CLI fills these without any
AI calls and lints its own output:

```text
$ npx wakebook post --channel x
wakebook 0.1.0 is out: add the wakebook command line (cli), launch post templates for LinkedIn, X, Bluesky and README (post) and write Keep a Changelog sections, keep older ones (changelog). https://github.com/aijacob/wakebook

#opensource #devtools
```

A template cannot always reach LinkedIn's 120-word floor, and the lint says so
instead of padding the post:

```text
$ npx wakebook post --channel linkedin
wakebook 0.1.0 is out: add the wakebook command line (cli).

wakebook: Turns a repo's git history into a CHANGELOG, GitHub release notes and launch posts. This release brings 15 new features and 5 fixes.

What changed:

- Add the wakebook command line (cli)
- Launch post templates for LinkedIn, X, Bluesky and README (post)
- Write Keep a Changelog sections, keep older ones (changelog)
- Classify conventional and plain-English commits (classify)
- Read git history and resolve the commit range (core)

Try it with npx wakebook

Release notes and full changelog: https://github.com/aijacob/wakebook

#opensource #devtools

error linkedin-words     88 words; aim for 120 to 220
```

That is where the agent skill comes in: it reads the same data, writes the post
in your voice, and runs `wakebook lint-post` on its draft until it passes. The
lint catches the usual problems:

```text
$ npx wakebook lint-post draft.txt --channel x
114/280
error banned-phrase      banned phrase "excited to announce"
error banned-phrase      banned phrase "game-changer"
error hashtags           4 hashtags; the limit is 3
error emoji-wall         3 emoji in a row
```

## Where AI fits

The CLI is deterministic: same history, same output, no AI calls, no network
calls except the GitHub API when you give it a token. Posts come from templates.

The agent skill is where the writing happens. It:

1. Runs `wakebook --json` and reads the version, entries, contributors and links.
2. Checks every `needsReview` entry with `git show` before mentioning it.
3. Reads `.wakebook/voice.md`, your tone notes and 2 or 3 posts you wrote.
4. Writes the posts, then runs `wakebook lint-post` on each draft and fixes every
   finding until it exits 0.
5. Shows you the result. It never posts, publishes, tags or pushes anything.

## JSON output

`wakebook --json` is the contract between the CLI and the skill, and it is handy
in scripts:

```json
{
  "version": { "current": "5.2.1", "next": "5.3.0", "bump": "minor", "reason": "new feature", "tag": "v5.3.0" },
  "counts": { "total": 76, "kept": 45, "visible": 11, "dropped": 31, "needsReview": 0 },
  "entries": [
    {
      "section": "Added", "type": "feat", "scope": null, "breaking": false,
      "description": "Allow conditional revalidation for QUERY requests",
      "pr": { "number": 7366, "url": "https://github.com/expressjs/express/pull/7366" },
      "confidence": "high", "reasons": ["conventional"], "needsReview": false
    }
  ],
  "hidden": [], "dropped": [], "contributors": [],
  "changelog": "## [5.3.0] - ...", "release": "## Highlights ...",
  "posts": { "linkedin": { "text": "...", "findings": [] }, "x": { "text": "...", "findings": [] } }
}
```

Trimmed for space. Every rule id that can appear in `reasons`, `dropped[].reason`
and lint findings is listed in [docs/rules.md](docs/rules.md) with an example.

## Configuration

`wakebook.config.json` at the project root. Every key is optional and CLI flags
override it. Run `npx wakebook init` to create one. The full schema is in
[schema/wakebook.config.schema.json](schema/wakebook.config.schema.json).

```json
{
  "$schema": "https://raw.githubusercontent.com/aijacob/wakebook/main/schema/wakebook.config.schema.json",
  "project": { "name": "wakebook", "description": "Changelogs and launch posts from git history", "install": "npx wakebook" },
  "tagPrefix": "v",
  "changelog": { "includeTypes": ["feat", "fix", "perf", "revert", "deprecate", "remove", "security", "change", "docs"] },
  "filters": { "bots": true, "vague": true },
  "posts": { "hashtags": ["opensource"], "extraBannedPhrases": ["blazing fast"] }
}
```

| Key | Default | What it does |
| --- | --- | --- |
| `project.name`, `project.description`, `project.url`, `project.install` | from `package.json` and the remote | Used in posts |
| `repo` | from the `origin` remote | `owner/name`, for links and the GitHub API |
| `tagPrefix` | any tag with a digit | Version tag prefix, such as `v` or `my-pkg@` |
| `path` | | Only commits that touch this directory |
| `changelog.file` | `CHANGELOG.md` | File that `--write` updates |
| `changelog.includeTypes` | `feat fix perf revert deprecate remove security change` | Types shown. Add `docs`, `refactor`, `deps` and so on to show them |
| `changelog.showHashes`, `changelog.linkPRs` | `true` | Link commits and PRs |
| `filters.merges`, `.reverts`, `.bots`, `.releases`, `.formatting`, `.lockfiles`, `.empty`, `.vague` | `true` | Noise filters |
| `bots` | dependabot, renovate, github-actions and others | Extra bot names or emails |
| `version.zeroMajor` | `shift` | In 0.x, a breaking change bumps the minor. `semver` turns that off |
| `version.bumpFiles` | `package.json`, `package-lock.json`, `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json` | Files `--bump` writes |
| `release.highlights` | `3` | Entries that lead the release notes |
| `posts.hashtags`, `posts.maxHashtags` | `[]`, `3` | Hashtags added to posts, and the most allowed |
| `posts.link` | the release page | Link used in posts |
| `posts.bannedPhrases`, `.extraBannedPhrases`, `.allowPhrases` | see [docs/rules.md](docs/rules.md#banned-phrase-error) | Replace, extend or trim the banned list |
| `posts.voice` | `.wakebook/voice.md` | Tone notes and example posts for the skill |
| `posts.linkedin.minWords`, `.maxWords` | `120`, `220` | LinkedIn word range |
| `posts.x.maxChars`, `.maxThread` | `280`, `5` | X limits |
| `posts.bluesky.maxChars` | `300` | Bluesky limit |
| `lint.failOn` | `error` | Default for `--fail-on` |
| `lint.types`, `lint.scopes` | Conventional types, any scope | Allowed commit types and scopes |
| `lint.headerMaxLength`, `.headerHardLength` | `72`, `100` | Header length warning and error |
| `github.maxLookups` | `60` | Most API calls used to match commits to PRs |

## Monorepos

Give each package a tag prefix and a path:

```sh
npx wakebook changelog --path packages/alpha --tag-prefix alpha@
```

Only commits that touch `packages/alpha` are read, the range starts at the last
`alpha@` tag, and the next tag is `alpha@1.1.0`.

## How it compares

- **[git-cliff](https://github.com/orhun/git-cliff)** is a fast Rust binary with Tera templates and regex commit parsers, and it is the most flexible of the four for changelog layout. Non-conventional commits are kept or dropped by flags, or sorted by regexes you write against the message; it does not classify by the files a commit touched. It does not write release posts.
- **[release-please](https://github.com/googleapis/release-please)** runs the whole release: it opens a release PR, bumps versions in many ecosystems and creates the GitHub release. It needs Conventional Commits, and it publishes releases as part of that flow. It does not write release posts.
- **[changesets](https://github.com/changesets/changesets)** is built for monorepos: contributors write a changeset file in each PR, and the changelog comes from those files. That gives good entries going forward, but it cannot recover history from before you adopted it. It does not write release posts.
- **[conventional-changelog](https://github.com/conventional-changelog/conventional-changelog)** is the original generator, with presets such as angular. Commits outside the preset's format do not make it into the changelog. It does not write release posts.
- **wakebook** classifies any history, says how sure it is about each entry, and writes and lints launch posts. It has fewer template options than git-cliff, no release PR flow like release-please, and no per-PR changeset files like changesets. If you already use one of those for releases, wakebook can still run next to it for the posts.

## Privacy

No telemetry. wakebook reads your local git history and calls the GitHub API only
when you give it a token (`--token`, `GITHUB_TOKEN` or `GH_TOKEN`). `--no-github`
turns that off even when a token is set.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Run `npm test` before you open a pull
request. Security problems go to [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). Copyright (c) 2026 Athul Iyju Jacob.
