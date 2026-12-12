# Contributing

Thanks for helping. wakebook is small on purpose: one core, no runtime
dependencies, four ways to run it (CLI, agent skill, Claude Code plugin, GitHub
Action).

## Set up

You need Node 20 or later and git.

```sh
git clone https://github.com/aijacob/wakebook.git
cd wakebook
npm test
```

There is nothing to install. `npm test` builds the fixture repos in your temp
folder and runs every `test/*.test.js` file with `node:test`. The same commands
work in PowerShell, cmd and bash.

Run the CLI from your clone against any repository:

```sh
node cli/wakebook.js -C ../some-repo
```

## Layout

| Path | What it is |
| --- | --- |
| `src/` | The core: git reading, classification, filters, renderers, lint rules, CLI |
| `cli/wakebook.js` | The executable |
| `action/run.js`, `action.yml` | The GitHub Action |
| `skills/wakebook/SKILL.md` | The agent skill |
| `.claude-plugin/`, `commands/` | The Claude Code plugin |
| `schema/` | JSON schema for `wakebook.config.json` |
| `test/fixtures/build.js` | Builds the conventional, messy, bot-heavy and monorepo fixture repos |
| `docs/rules.md` | Every classification, filter and lint rule with an example |

## Changing behavior

- A new classification, filter or lint rule needs an id, a test and an entry in
  `docs/rules.md` with an example.
- If a rule needs a new kind of history, add commits to a fixture in
  `test/fixtures/build.js` and bump `FIXTURE_VERSION` so cached fixtures rebuild.
- Keep the CLI deterministic. No AI calls, no network calls except the GitHub API
  when the user gives a token.
- Keep it cross-platform: Node scripts only, `path.join` for paths, git called
  with argument arrays.

## Commits and pull requests

Use Conventional Commits. You can check your branch with:

```sh
node cli/wakebook.js lint-commits --from origin/main
```

Pull requests run the test matrix on Linux, Windows and macOS with Node 20 and 22,
and the commit lint.

## Writing style for docs

Plain and specific. No hype words. No em dashes: `npm test` fails if one shows
up anywhere in the repo.
