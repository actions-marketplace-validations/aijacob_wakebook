---
name: wakebook
description: Turn git history into a CHANGELOG, release notes and launch posts. Use when asked for a changelog, release notes, the next version, or a LinkedIn, X or Bluesky post about a release.
---

# wakebook

wakebook reads a repository's git history and turns it into a Keep a Changelog
section, GitHub release notes, a suggested next version and launch posts.

The CLI is deterministic. It classifies commits, filters noise and fills post
templates without any AI calls. Your job in this skill is the writing the CLI
cannot do: read its JSON, check the entries it is unsure about, write posts in
the author's voice, and lint your own drafts with the CLI before you show them.

## Run the CLI

Use the first of these that works:

1. Installed as a Claude Code plugin: `node "${CLAUDE_PLUGIN_ROOT}/cli/wakebook.js"`
2. From npm: `npx -y wakebook@latest`
3. Inside a clone of the wakebook repo: `node cli/wakebook.js`

Below, `wakebook` means whichever one worked. The commands are the same in
PowerShell, cmd and bash. Run them from the repository the user is asking about.

| Command | What it does |
| --- | --- |
| `wakebook --json` | Everything: range, version, entries, dropped commits, changelog section, release notes, template posts with lint results |
| `wakebook changelog` | Prints the new CHANGELOG section. `--write` updates CHANGELOG.md |
| `wakebook version` | Prints the suggested next version. `--bump` writes it to package.json and friends |
| `wakebook release` | Prints release notes. `--draft --yes` creates or updates a GitHub draft release |
| `wakebook post --channel linkedin\|x\|bluesky\|readme` | Prints a template post and lints it. `--thread` for X or Bluesky threads |
| `wakebook lint-post <file> --channel <c>` | Lints a post you wrote. Exit 0 means clean |
| `wakebook lint-commits` | Checks commits against Conventional Commits |

Range flags work on every command: `--from <ref>`, `--to <ref>`, `--since <date>`,
`--path <dir>` and `--tag-prefix <prefix>` for monorepos. The default range is the
last version tag to HEAD.

Exit codes: 0 clean, 1 lint findings at or above `--fail-on`, 2 tool error. On
exit 2, read stderr, fix the cause (wrong ref, not a git repo, bad config) and
tell the user what happened.

## When invoked as /wakebook:wakebook with no other request

Preview everything:

1. Run `wakebook` (text output) and show the user the summary: range, commit
   counts, suggested version and why, the changelog section and the release notes.
2. List any entries under "Needs review" and anything surprising in "Dropped".
3. Offer the next steps: write the changelog, draft posts, or create a draft release.
   Do not do any of them until the user picks one.

## Read the JSON

`wakebook --json` returns one object. The fields you need:

- `version.current`, `version.next`, `version.bump`, `version.reason`, `version.tag`
- `entries[]`: commits that appear in the changelog. Each has `section`, `type`,
  `scope`, `description`, `body`, `breaking`, `breakingNote`, `pr` (number, url,
  title, labels, author), `confidence` (high, medium, low), `reasons` (rule ids
  from docs/rules.md) and `needsReview`
- `hidden[]`: kept commits whose type is hidden by default (docs, tests, CI, chores)
- `dropped[]`: commits filtered as noise, each with a `reason`
- `contributors[]`: humans only, with GitHub `handle` when known
- `posts.<channel>`: template text plus `findings` from the post lint
- `context`: project `name`, `description`, `link`, `install` and `hashtags`
- `warnings[]`: anything the CLI wants you to pass on

## Check low-confidence entries first

For every entry with `needsReview: true`, look at the change before you write
about it: `git show --stat <hash>`, and the diff if the stat is not enough. Then
either describe it correctly in your post, or leave it out. Tell the user which
entries you checked and what you decided. If an entry looks misclassified (a
feature filed under Changed, say), say so, and suggest a `wakebook.config.json`
change or a better commit message for next time.

## Write launch posts

1. Run `wakebook --json` and read `entries`, `version`, `context` and `contributors`.
2. Read `.wakebook/voice.md` if it exists. Match the tone notes and the rhythm of
   the example posts. Do not copy their content.
3. Pick what to say. Lead with what a user of the project gets, not how it was built.
   Breaking changes always get a line telling people what to do.
4. Write each post to a file outside the repository's tracked files (a temp
   file is fine), then lint it:
   `wakebook lint-post <file> --channel <c>` (add `--thread` for a thread, with
   posts separated by a line containing only `---`).
5. Fix every finding and lint again until the command exits 0.
6. Show the user the final posts and the lint result. Posting is theirs to do.

Channel rules the lint enforces:

- LinkedIn: 120 to 220 words, a hook line under 150 characters, 3 to 5 concrete
  changes as a list, exactly one link.
- X: one post under 280 characters as X counts them (links count as 23). A thread
  has at most 5 posts, each under 280.
- Bluesky: 300 characters, links counted as written.
- Every channel: no em dashes, no phrases from the banned list (for example
  "excited to announce", "game-changer", "revolutionize", "unleash"), no emoji
  walls, no more than 3 hashtags, no placeholders.

## Changelog, version and release

- Show `wakebook changelog` output first. Run `--write` only when the user asks for
  the file to be updated. It replaces only the section being generated and leaves
  older sections untouched.
- `wakebook version` suggests a bump from breaking changes and features. In 0.x a
  breaking change bumps the minor version. Run `--bump` only when asked.
- `wakebook release --draft` needs a GitHub token and creates a draft release. It
  never publishes. In an agent shell it refuses to run without `--yes`, so ask the
  user in chat first, name the tag and repository, and add `--yes` only after they
  say yes.

## Never

- Publish a release, push commits or tags, or post to any social network.
- Run `--write`, `--bump` or `--draft` without the user asking for that step.
- Invent changes, numbers, users, benchmarks or quotes that are not in the JSON
  or in a diff you read.
- Describe a `needsReview` entry without checking it.
- Credit bots as contributors.
- Use em dashes or banned phrases, or show a post that has not passed `lint-post`.
- Add AI attribution lines to posts, commits or files.
