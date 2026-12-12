# Security

## Supported versions

Security fixes go into the latest release.

## Reporting a problem

Email aijacob@oldport.ae with the details, or use GitHub's private vulnerability
reporting on this repository. Please do not open a public issue for a security
problem. You will get a reply within 7 days.

## What wakebook does with your data

- It reads your local git history by running the git binary.
- It makes network calls only to the GitHub API, and only when you give it a
  token (`--token`, `GITHUB_TOKEN` or `GH_TOKEN`). `--no-github` turns that off.
- It sends no telemetry.
- It writes files only when you ask: `changelog --write` writes the changelog,
  `version --bump` writes manifest versions, `init` writes its config files.
- `release --draft` creates or updates a draft release. It never publishes a
  release and never edits a published one.
