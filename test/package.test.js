import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaults } from '../src/config.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const json = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));
const AUTHOR = 'Athul Iyju Jacob';

test('every config default is described in the JSON schema', () => {
  const schema = json('schema/wakebook.config.schema.json');
  const walk = (obj, props, path) => {
    for (const [k, v] of Object.entries(obj)) {
      assert.ok(props && props[k], `schema is missing ${path}${k}`);
      if (v && typeof v === 'object' && !Array.isArray(v)) walk(v, props[k].properties, `${path}${k}.`);
    }
  };
  walk(defaults(), schema.properties, '');
});

test('versions and authors agree across package, plugin and marketplace', () => {
  const pkg = json('package.json');
  const plugin = json('.claude-plugin/plugin.json');
  const market = json('.claude-plugin/marketplace.json');
  assert.equal(plugin.version, pkg.version);
  assert.equal(market.plugins[0].version, pkg.version);
  assert.equal(plugin.name, market.plugins[0].name);
  assert.match(pkg.author, new RegExp(AUTHOR));
  assert.equal(plugin.author.name, AUTHOR);
  assert.equal(market.owner.name, AUTHOR);
  assert.match(readFileSync(join(root, 'action.yml'), 'utf8'), new RegExp(`author: '${AUTHOR}`));
  assert.match(readFileSync(join(root, 'LICENSE'), 'utf8'), /Copyright \(c\) 2026 Athul Iyju Jacob/);
});

test('skill frontmatter has a name and a short description', () => {
  const text = readFileSync(join(root, 'skills/wakebook/SKILL.md'), 'utf8').replace(/\r\n/g, '\n');
  const m = /^---\n([\s\S]*?)\n---/.exec(text);
  assert.ok(m);
  assert.match(m[1], /^name: wakebook$/m);
  const desc = /^description: (.+)$/m.exec(m[1]);
  assert.ok(desc && desc[1].length < 200, 'description under 200 characters');
});

test('no em dashes in docs, skill, commands or source', () => {
  const bad = [];
  const skip = new Set(['node_modules', '.git']);
  const visit = (dir) => {
    for (const name of readdirSync(dir)) {
      if (skip.has(name)) continue;
      const p = join(dir, name);
      if (statSync(p).isDirectory()) { visit(p); continue; }
      if (!/\.(md|js|json|yml|yaml|svg|html)$/.test(name)) continue;
      const text = readFileSync(p, 'utf8');
      // Tests and lint rules mention the character on purpose, written as an escape.
      if (text.includes('\u2014')) bad.push(p.slice(root.length + 1));
    }
  };
  visit(root);
  assert.deepEqual(bad, []);
});
