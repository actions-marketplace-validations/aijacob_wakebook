---
description: Write launch posts for the latest release from git history, in your voice, and lint them
argument-hint: "[linkedin|x|bluesky|readme] [--thread] [--from <ref>] [--to <ref>]"
---

Use the wakebook skill to write launch posts for this repository.

Arguments: $ARGUMENTS

1. Channels: use the channels named in the arguments. With none named, write a
   LinkedIn post and a single X post. `--thread` means an X or Bluesky thread.
   Pass any range flags (`--from`, `--to`, `--since`, `--path`, `--tag-prefix`)
   through to every wakebook command.
2. Run wakebook with `--json` and read the version, entries, contributors and
   context. Check every entry marked `needsReview` with `git show --stat` before
   you mention it.
3. Read `.wakebook/voice.md` if it exists and match its tone.
4. Write each post to a temporary file and run
   `wakebook lint-post <file> --channel <channel>` (with `--thread` for threads).
   Fix every finding and lint again until it exits 0.
5. Show the final posts, which entries you checked, and the lint result. Do not
   post anything anywhere.
