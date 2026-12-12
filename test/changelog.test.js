import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeChangelog, HEADER } from '../src/changelog.js';

const OLD = `# Changelog

Hand-written intro that must survive.

## [Unreleased]

### Added

- Old unreleased line

## [1.0.0] - 2026-01-01

### Added

-   Odd   spacing   kept   exactly

## [0.9.0] - 2025-12-01

### Fixed

- Something

[Unreleased]: https://github.com/acme/x/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/acme/x/compare/v0.9.0...v1.0.0
[0.9.0]: https://github.com/acme/x/releases/tag/v0.9.0
`;

const NEW = '## [1.1.0] - 2026-02-01\n\n### Added\n\n- New thing';

test('creates a file with the Keep a Changelog header', () => {
  const out = mergeChangelog(null, NEW, { key: '1.1.0', link: 'https://x/compare/a...b', unreleasedLink: null });
  assert.ok(out.startsWith(HEADER));
  assert.match(out, /## \[1\.1\.0\] - 2026-02-01/);
  assert.match(out, /\[1\.1\.0\]: https:\/\/x\/compare\/a\.\.\.b\n$/);
});

test('a release replaces [Unreleased] and leaves older sections byte for byte', () => {
  const out = mergeChangelog(OLD, NEW, {
    key: '1.1.0',
    link: 'https://github.com/acme/x/compare/v1.0.0...v1.1.0',
    unreleasedLink: 'https://github.com/acme/x/compare/v1.1.0...HEAD',
  });
  assert.doesNotMatch(out, /Old unreleased line/);
  assert.match(out, /Hand-written intro that must survive\./);
  const olderStart = OLD.indexOf('## [1.0.0]');
  const olderEnd = OLD.indexOf('[Unreleased]: ');
  assert.ok(out.includes(OLD.slice(olderStart, olderEnd)), 'older sections are unchanged');
  assert.ok(out.indexOf('## [1.1.0]') < out.indexOf('## [1.0.0]'), 'newest first');
  assert.match(out, /\[Unreleased\]: https:\/\/github\.com\/acme\/x\/compare\/v1\.1\.0\.\.\.HEAD/);
  assert.match(out, /\[1\.1\.0\]: https:\/\/github\.com\/acme\/x\/compare\/v1\.0\.0\.\.\.v1\.1\.0\n\[1\.0\.0\]/);
  assert.match(out, /\[0\.9\.0\]: https:\/\/github\.com\/acme\/x\/releases\/tag\/v0\.9\.0\n$/);
});

test('writing the same release twice gives the same file', () => {
  const meta = { key: '1.1.0', link: 'https://l/1', unreleasedLink: 'https://l/u' };
  const once = mergeChangelog(OLD, NEW, meta);
  assert.equal(mergeChangelog(once, NEW, meta), once);
});

test('an unreleased section replaces the previous unreleased section only', () => {
  const out = mergeChangelog(OLD, '## [Unreleased]\n\n### Fixed\n\n- Fresh', { key: 'Unreleased', link: 'https://github.com/acme/x/compare/v1.0.0...HEAD', unreleasedLink: null });
  assert.match(out, /- Fresh/);
  assert.doesNotMatch(out, /Old unreleased line/);
  assert.match(out, /## \[1\.0\.0\] - 2026-01-01/);
  assert.equal((out.match(/## \[Unreleased\]/g) || []).length, 1);
});

test('CRLF files stay CRLF', () => {
  const crlf = OLD.replace(/\n/g, '\r\n');
  const out = mergeChangelog(crlf, NEW, { key: '1.1.0', link: null, unreleasedLink: null });
  assert.ok(out.includes('\r\n'));
  assert.doesNotMatch(out.replace(/\r\n/g, ''), /\n/);
});

test('a file without sections gets the new one after its intro', () => {
  const out = mergeChangelog('# Changelog\n\nNotes.\n', NEW, { key: '1.1.0', link: null, unreleasedLink: null });
  assert.equal(out, '# Changelog\n\nNotes.\n\n## [1.1.0] - 2026-02-01\n\n### Added\n\n- New thing\n');
});

test('rewriting a section after links appear keeps one blank line', () => {
  const first = mergeChangelog(null, NEW, { key: '1.1.0', link: null, unreleasedLink: null });
  const second = mergeChangelog(first, NEW, { key: '1.1.0', link: 'https://l/1', unreleasedLink: null });
  assert.doesNotMatch(second, /\n\n\n/);
  assert.match(second, /- New thing\n\n\[1\.1\.0\]: https:\/\/l\/1\n$/);
});
