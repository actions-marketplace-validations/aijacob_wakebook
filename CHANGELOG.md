# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-12

### Added

- **release:** Lead highlights with the largest changes ([64ff3b5](https://github.com/aijacob/wakebook/commit/64ff3b56f8d6630f87b0163e2609822538505df8))
- **config:** JSON schema for wakebook.config.json ([d23fd33](https://github.com/aijacob/wakebook/commit/d23fd33625d680f819aee0bb2673647beb48de85))
- **plugin:** Add Claude Code plugin with /wakebook-post command ([7e5be4a](https://github.com/aijacob/wakebook/commit/7e5be4ac1e4d68bd02f5e230526a1bad434c575d))
- **skill:** Agent skill that writes and lints launch posts ([866f749](https://github.com/aijacob/wakebook/commit/866f749c93a3b0903e46f883e9b8a3ac8f41de32))
- **action:** Draft release notes on tags, lint commits on PRs ([7ef8259](https://github.com/aijacob/wakebook/commit/7ef8259c39c8abb66072d4ee94b2a815561a7302))
- **cli:** Add the wakebook command line ([2f010cb](https://github.com/aijacob/wakebook/commit/2f010cb75d3499fb5ce00edcdaab2f191be0f444))
- **lint:** Conventional commit lint with suggested fixes ([dac1b7a](https://github.com/aijacob/wakebook/commit/dac1b7a58bed7818109bfd6af45000011da2ee30))
- **post:** Launch post templates for LinkedIn, X, Bluesky and README ([bb6eb29](https://github.com/aijacob/wakebook/commit/bb6eb29dc17ad71271da16558c00c0ab6ebd0210))
- **release:** Release notes with highlights and contributors ([9acbbb1](https://github.com/aijacob/wakebook/commit/9acbbb182966bf8c549a8a7e3dba256b30a3ccc3))
- **version:** Suggest the next semver version and bump manifest files ([41f1d50](https://github.com/aijacob/wakebook/commit/41f1d50bf25e226a6657555f9c8b883dbd3b1cce))
- **changelog:** Write Keep a Changelog sections, keep older ones ([4afefaa](https://github.com/aijacob/wakebook/commit/4afefaafec9c385e3dabfd227f735f7aa818aae7))
- **github:** Match commits to pull requests through the GitHub API ([27068b8](https://github.com/aijacob/wakebook/commit/27068b84b2abd3794c09f893aaa9981cb5c23b6f))
- **filter:** Drop merges, reverts, bots, release and noise commits ([4633011](https://github.com/aijacob/wakebook/commit/463301114fff8909e04bbf168eb8ebf996412c11))
- **classify:** Classify conventional and plain-English commits ([14da138](https://github.com/aijacob/wakebook/commit/14da13852f6bfafabf8d484be2c42eabc234b4a1))
- **core:** Read git history and resolve the commit range ([40ca750](https://github.com/aijacob/wakebook/commit/40ca75083cf9dd088c1e6752c83fbe6e793787b8))

### Fixed

- **cli:** Clear error for a missing lint-post file ([68412d8](https://github.com/aijacob/wakebook/commit/68412d8b55b01b821c9af8fa1a93feed16ce89b0))
- Use git format escapes and robust entry detection on Windows ([fb40d80](https://github.com/aijacob/wakebook/commit/fb40d8081ded990090725e083fdc4b781775bda3))
- **changelog:** Keep one blank line after a rewritten section ([02c5463](https://github.com/aijacob/wakebook/commit/02c546390c0a0065c2d5d8170c1ec5f4c44a45fb))
- **post:** Stop counting file names such as config.json as links ([6a89026](https://github.com/aijacob/wakebook/commit/6a890266e0172c583d0080f76af4f76666d42bc3))
- **lint:** Stop flagging proper nouns in subject-case ([5c970a9](https://github.com/aijacob/wakebook/commit/5c970a99570a1c9d5fb8c03f1cefd714fa505bd9))
- **post:** Skip squash bodies in post details, suggest npm install ([6746310](https://github.com/aijacob/wakebook/commit/67463102f8e5f0ab4cb883233efd734f6ac598c5))
- Drop release commits with a PR number, clearer post intros ([11eec4c](https://github.com/aijacob/wakebook/commit/11eec4c76e01fe6a32accbf4252e9ff29a8b3336))

[0.1.0]: https://github.com/aijacob/wakebook/releases/tag/v0.1.0
