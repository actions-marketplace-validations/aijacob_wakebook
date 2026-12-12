// Builds the fixture git repos used by the tests: conventional, messy,
// bot-heavy and monorepo. Pure Node plus the git binary, so it runs the same
// on Windows, macOS and Linux.
//
//   node test/fixtures/build.js [outDir]
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync, existsSync, readFileSync, renameSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const FIXTURE_VERSION = '4';

const HUMAN = { name: 'Mira Okafor', email: 'mira@example.com' };
const HUMAN2 = { name: 'Dev Patel', email: '4242+devpatel@users.noreply.github.com' };
const DEPENDABOT = { name: 'dependabot[bot]', email: '49699333+dependabot[bot]@users.noreply.github.com' };
const RENOVATE = { name: 'renovate[bot]', email: '29139614+renovate[bot]@users.noreply.github.com' };
const ACTIONS = { name: 'github-actions[bot]', email: '41898282+github-actions[bot]@users.noreply.github.com' };

class Repo {
  /** @param {string} dir @param {string} name */
  constructor(dir, name) {
    this.dir = dir;
    this.clock = Date.UTC(2026, 0, 5, 9, 0, 0);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    this.git('init', '-q', '-b', 'main');
    this.git('config', 'core.autocrlf', 'false');
    this.git('config', 'commit.gpgsign', 'false');
    this.git('config', 'tag.gpgsign', 'false');
    this.git('remote', 'add', 'origin', `https://github.com/acme/${name}.git`);
  }

  /** @param {...string} args */
  git(...args) {
    const date = new Date(this.clock).toISOString();
    return execFileSync('git', args, {
      cwd: this.dir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        GIT_AUTHOR_DATE: date,
        GIT_COMMITTER_DATE: date,
        GIT_COMMITTER_NAME: this.who ? this.who.name : HUMAN.name,
        GIT_COMMITTER_EMAIL: this.who ? this.who.email : HUMAN.email,
        GIT_AUTHOR_NAME: this.who ? this.who.name : HUMAN.name,
        GIT_AUTHOR_EMAIL: this.who ? this.who.email : HUMAN.email,
        GIT_CONFIG_NOSYSTEM: '1',
      },
    });
  }

  /** @param {string} path @param {string} content */
  write(path, content) {
    const full = join(this.dir, ...path.split('/'));
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
    return this;
  }

  /** @param {string} path @param {string} line */
  append(path, line) {
    const full = join(this.dir, ...path.split('/'));
    const prev = existsSync(full) ? readFileSync(full, 'utf8') : '';
    return this.write(path, `${prev}${line}\n`);
  }

  /**
   * @param {string} message
   * @param {Record<string, string>} files
   * @param {{ name: string, email: string }} [who]
   */
  commit(message, files = {}, who = HUMAN) {
    this.clock += 3600 * 1000;
    this.who = who;
    for (const [p, c] of Object.entries(files)) this.append(p, c);
    this.git('add', '-A');
    this.git('commit', '-q', '--allow-empty', '-m', message);
    return this.git('rev-parse', 'HEAD').trim();
  }

  /** @param {string} name */
  tag(name) {
    this.git('tag', name);
  }
}

/** @param {string} root */
function conventional(root) {
  const r = new Repo(join(root, 'conventional'), 'conventional');
  r.write('package.json', JSON.stringify({ name: 'acme-cli', version: '1.0.0', description: 'Ships files to the cloud' }, null, 2) + '\n');
  r.commit('feat: initial command line interface', { 'src/cli.js': 'export const cli = 1;' });
  r.commit('fix: exit with code 2 on bad flags', { 'src/cli.js': '// exit 2' });
  r.commit('docs: add usage section', { 'README.md': '# acme' });
  r.tag('v1.0.0');
  r.commit('feat(upload): add --dry-run flag (#12)', { 'src/upload.js': 'export const dry = true;' });
  r.commit('fix(upload): retry on HTTP 429 (#14)\n\nThe server asks clients to slow down. We now wait and retry.\n\nCo-authored-by: Dev Patel <4242+devpatel@users.noreply.github.com>\nSigned-off-by: Mira Okafor <mira@example.com>', { 'src/upload.js': '// retry' }, HUMAN);
  r.commit('chore: update editorconfig', { '.editorconfig': 'root = true' });
  r.commit('test: cover upload retries', { 'test/upload.test.js': 'test()' });
  r.commit('perf(scan): skip node_modules while walking', { 'src/scan.js': '// skip' }, HUMAN2);
  r.commit('feat(auth)!: require tokens from env only\n\nBREAKING CHANGE: the --token flag is gone. Set ACME_TOKEN instead.\n\nGenerated with SomeTool', { 'src/auth.js': '// env' });
  r.commit('deprecate: old config key "bucketName"', { 'src/config.js': '// deprecated' });
  r.commit('fix(security): escape file names in shell output', { 'src/shell.js': '// escape' }, HUMAN2);
  r.commit('ci: run tests on windows', { '.github/workflows/ci.yml': 'on: push' });
  return r.dir;
}

/** @param {string} root */
function messy(root) {
  const r = new Repo(join(root, 'messy'), 'messy');
  r.write('package.json', JSON.stringify({ name: 'messy-lib', version: '1.1.0' }, null, 2) + '\n');
  r.commit('initial import', { 'lib/index.js': 'module.exports = {}' });
  r.commit('1.1.0', { 'package.json': '' });
  r.tag('1.1.0');
  r.commit('Add retry option to the HTTP client', { 'lib/http.js': 'retry' });
  r.commit('Fixed crash when config file is missing', { 'lib/config.js': 'guard' });
  r.commit('Update README', { 'README.md': 'more docs' });
  r.commit('tests for the parser', { 'test/parser.test.js': 'it()' });
  r.commit('wip', { 'lib/parser.js': 'partial' });
  r.commit('Bump lodash from 4.17.20 to 4.17.21', { 'package.json': ' ', 'package-lock.json': '{}' });
  r.commit('regenerate lockfile', { 'package-lock.json': '{ }' });
  // Formatting-only commit: same text, different whitespace.
  r.write('lib/http.js', 'retry  \n');
  r.commit('Run prettier on lib');
  // Feature branch merged with a merge commit.
  r.git('checkout', '-q', '-b', 'feature/stream');
  r.commit('streaming parser, first pass', { 'lib/stream.js': 'stream' }, HUMAN2);
  r.commit('address review comments', { 'lib/stream.js': 'review' }, HUMAN2);
  r.git('checkout', '-q', 'main');
  r.clock += 3600 * 1000;
  r.who = HUMAN;
  r.git('merge', '-q', '--no-ff', '-m', 'Merge pull request #7 from devpatel/feature/stream\n\nStreaming parser', 'feature/stream');
  // A change and its revert inside the range cancel out.
  const bad = r.commit('Use new cache backend', { 'lib/cache.js': 'v2' });
  r.commit(`Revert "Use new cache backend"\n\nThis reverts commit ${bad}.`, { 'lib/cache.js': 'v1' });
  r.commit('Remove deprecated sync API', { 'lib/sync.js': 'gone' });
  r.commit('Improve error messages for invalid JSON', { 'lib/parser.js': 'errors' });
  r.commit('misc', { 'lib/util.js': 'misc' });
  return r.dir;
}

/** @param {string} root */
function botHeavy(root) {
  const r = new Repo(join(root, 'bot-heavy'), 'bot-heavy');
  r.write('package.json', JSON.stringify({ name: 'bot-heavy', version: '0.3.0' }, null, 2) + '\n');
  r.commit('feat: first version', { 'index.js': '1' });
  r.tag('v0.3.0');
  r.commit('chore(deps): bump undici from 6.1.0 to 6.2.0', { 'package.json': ' ', 'package-lock.json': '{}' }, DEPENDABOT);
  r.commit('chore(deps): update dependency eslint to v9', { 'package.json': '  ', 'package-lock.json': '{ }' }, RENOVATE);
  r.commit('fix: handle empty input', { 'index.js': 'empty' });
  r.commit('chore(deps): bump semver from 7.5.0 to 7.6.0', { 'package-lock.json': '{  }' }, DEPENDABOT);
  r.commit('Update generated files', { 'dist/index.js': 'built' }, ACTIONS);
  r.commit('chore(deps): update actions/checkout action to v5', { '.github/workflows/ci.yml': 'v5' }, RENOVATE);
  r.commit('feat: add --quiet flag', { 'index.js': 'quiet' }, HUMAN2);
  r.commit('chore(deps): bump undici from 6.2.0 to 6.3.0', { 'package.json': '   ', 'package-lock.json': '{   }' }, DEPENDABOT);
  return r.dir;
}

/** @param {string} root */
function monorepo(root) {
  const r = new Repo(join(root, 'monorepo'), 'monorepo');
  r.write('packages/alpha/package.json', JSON.stringify({ name: 'alpha', version: '1.0.0' }, null, 2) + '\n');
  r.write('packages/beta/package.json', JSON.stringify({ name: 'beta', version: '2.0.0' }, null, 2) + '\n');
  r.commit('chore: set up workspace', { 'package.json': '{"private":true}' });
  r.tag('alpha@1.0.0');
  r.tag('beta@2.0.0');
  r.commit('feat(alpha): add parse()', { 'packages/alpha/index.js': 'parse' });
  r.commit('fix(beta): trim output', { 'packages/beta/index.js': 'trim' });
  r.commit('feat(beta): add colors', { 'packages/beta/index.js': 'colors' });
  r.tag('beta@2.1.0');
  r.commit('fix(alpha): handle BOM in input', { 'packages/alpha/index.js': 'bom' });
  r.commit('docs: root readme', { 'README.md': 'mono' });
  return r.dir;
}

/**
 * Build every fixture repo, or reuse them when they already exist for this
 * fixture version.
 * @param {string} [outDir]
 * @returns {{ root: string, conventional: string, messy: string, botHeavy: string, monorepo: string }}
 */
export function buildFixtures(outDir = join(tmpdir(), `wakebook-fixtures-v${FIXTURE_VERSION}`)) {
  const paths = {
    root: outDir,
    conventional: join(outDir, 'conventional'),
    messy: join(outDir, 'messy'),
    botHeavy: join(outDir, 'bot-heavy'),
    monorepo: join(outDir, 'monorepo'),
  };
  const ready = (dir) => existsSync(join(dir, '.built')) && readFileSync(join(dir, '.built'), 'utf8') === FIXTURE_VERSION;
  if (ready(outDir)) return paths;
  // node:test runs test files in parallel processes. Each builds into its own
  // folder and renames it into place, so no process ever sees a half-built repo.
  const work = `${outDir}.tmp-${process.pid}-${Math.random().toString(36).slice(2)}`;
  mkdirSync(work, { recursive: true });
  conventional(work);
  messy(work);
  botHeavy(work);
  monorepo(work);
  writeFileSync(join(work, '.built'), FIXTURE_VERSION);
  if (ready(outDir)) {
    rmSync(work, { recursive: true, force: true });
    return paths;
  }
  if (existsSync(outDir)) rmSync(outDir, { recursive: true, force: true });
  // Windows can hold a just-written folder open for a moment (indexers,
  // antivirus), so retry the rename briefly before giving up.
  for (let attempt = 0; ; attempt += 1) {
    try {
      renameSync(work, outDir);
      break;
    } catch (err) {
      if (ready(outDir)) { rmSync(work, { recursive: true, force: true }); break; }
      const code = /** @type {any} */ (err).code;
      if (attempt < 10 && (code === 'EPERM' || code === 'EBUSY' || code === 'EACCES')) {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
        continue;
      }
      rmSync(work, { recursive: true, force: true });
      throw err;
    }
  }
  return paths;
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)).toLowerCase() === resolve(process.argv[1]).toLowerCase()) {
  const out = process.argv[2];
  const p = out ? buildFixtures(out) : buildFixtures();
  process.stdout.write(`${JSON.stringify(p, null, 2)}\n`);
}
