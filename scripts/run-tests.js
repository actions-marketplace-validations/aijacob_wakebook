// Runs every test/*.test.js file with node:test. A script instead of a glob
// in package.json, because cmd.exe on Windows does not expand globs.
import { readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { buildFixtures } from '../test/fixtures/build.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const testDir = join(root, 'test');
const files = readdirSync(testDir).filter((f) => f.endsWith('.test.js')).sort().map((f) => join(testDir, f));
const extra = process.argv.slice(2);
// Build the fixture repos once, before the test files start in parallel.
buildFixtures();
const res = spawnSync(process.execPath, ['--test', ...extra, ...files], { stdio: 'inherit', cwd: root });
process.exitCode = res.status ?? 1;
