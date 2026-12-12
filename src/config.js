import { readFileSync, existsSync } from 'node:fs';
import { join, isAbsolute } from 'node:path';
import { DEFAULT_BOTS, DEFAULT_FILTERS } from './filter.js';
import { DEFAULT_VISIBLE_TYPES } from './classify.js';

export const CONFIG_FILE = 'wakebook.config.json';

export const DEFAULT_BANNED_PHRASES = [
  'excited to announce',
  'thrilled to announce',
  'delighted to announce',
  'proud to announce',
  'game-changer',
  'game changer',
  'revolutionize',
  'revolutionizes',
  'revolutionizing',
  'unleash',
  'unleashes',
  'unleashing',
  'supercharge',
  'cutting-edge',
  'next-level',
  'best-in-class',
  'world-class',
  'seamless',
  'seamlessly',
  'look no further',
  "in today's fast-paced",
  'unlock the power',
  'take it to the next level',
];

export const DEFAULT_CONVENTIONAL_TYPES = [
  'feat', 'fix', 'docs', 'style', 'refactor', 'perf', 'test', 'build', 'ci', 'chore', 'revert',
  'deps', 'security', 'deprecate', 'remove',
];

/**
 * @typedef {object} Config
 * @property {{ name: string|null, description: string|null, url: string|null, install: string|null }} project
 * @property {string|null} repo
 * @property {string|null} tagPrefix
 * @property {string|null} path
 * @property {{ file: string, includeTypes: string[], showHashes: boolean, linkPRs: boolean, unreleasedTitle: string }} changelog
 * @property {import('./filter.js').FilterOptions} filters
 * @property {string[]} bots
 * @property {{ zeroMajor: 'shift'|'semver', bumpFiles: string[] }} version
 * @property {{ highlights: number }} release
 * @property {{ hashtags: string[], link: string|null, bannedPhrases: string[], extraBannedPhrases: string[], allowPhrases: string[], maxHashtags: number, voice: string, linkedin: { minWords: number, maxWords: number }, x: { maxChars: number, maxThread: number }, bluesky: { maxChars: number } }} posts
 * @property {{ failOn: 'error'|'warn'|'info'|'none', types: string[], scopes: string[], headerMaxLength: number, headerHardLength: number }} lint
 * @property {{ maxLookups: number }} github
 */

/** @returns {Config} */
export function defaults() {
  return {
    project: { name: null, description: null, url: null, install: null },
    repo: null,
    tagPrefix: null,
    path: null,
    changelog: { file: 'CHANGELOG.md', includeTypes: [...DEFAULT_VISIBLE_TYPES], showHashes: true, linkPRs: true, unreleasedTitle: 'Unreleased' },
    filters: { ...DEFAULT_FILTERS },
    bots: [...DEFAULT_BOTS],
    version: { zeroMajor: 'shift', bumpFiles: ['package.json', 'package-lock.json', '.claude-plugin/plugin.json', '.claude-plugin/marketplace.json'] },
    release: { highlights: 3 },
    posts: {
      hashtags: [],
      link: null,
      bannedPhrases: [...DEFAULT_BANNED_PHRASES],
      extraBannedPhrases: [],
      allowPhrases: [],
      maxHashtags: 3,
      voice: '.wakebook/voice.md',
      linkedin: { minWords: 120, maxWords: 220 },
      x: { maxChars: 280, maxThread: 5 },
      bluesky: { maxChars: 300 },
    },
    lint: { failOn: 'error', types: [...DEFAULT_CONVENTIONAL_TYPES], scopes: [], headerMaxLength: 72, headerHardLength: 100 },
    github: { maxLookups: 60 },
  };
}

/** @param {any} a @param {any} b @returns {any} */
function merge(a, b) {
  if (b === undefined) return a;
  if (Array.isArray(b) || typeof b !== 'object' || b === null) return b;
  const out = { ...(a || {}) };
  for (const [k, v] of Object.entries(b)) {
    if (k === '$schema') continue;
    out[k] = merge(a ? a[k] : undefined, v);
  }
  return out;
}

export class ConfigError extends Error {}

/**
 * Load wakebook.config.json from the repo root (or an explicit path) and
 * merge it over the defaults. Flags are merged last by the CLI.
 * @param {{ root: string, file?: string|null }} opts
 * @returns {{ config: Config, path: string|null }}
 */
export function loadConfig({ root, file = null }) {
  const path = file ? (isAbsolute(file) ? file : join(root, file)) : join(root, CONFIG_FILE);
  let user = {};
  let found = null;
  if (existsSync(path)) {
    try {
      user = JSON.parse(readFileSync(path, 'utf8').replace(/^﻿/, ''));
      found = path;
    } catch (err) {
      throw new ConfigError(`could not parse ${path}: ${/** @type {Error} */ (err).message}`);
    }
  } else if (file) {
    throw new ConfigError(`config file not found: ${path}`);
  }
  const config = merge(defaults(), user);
  validate(config);
  return { config, path: found };
}

/** @param {any} value @returns {Config} */
export function withOverrides(config, value) {
  return merge(config, value);
}

/** @param {Config} c */
function validate(c) {
  const errs = [];
  if (!['shift', 'semver'].includes(c.version.zeroMajor)) errs.push('version.zeroMajor must be "shift" or "semver"');
  if (!['error', 'warn', 'info', 'none'].includes(c.lint.failOn)) errs.push('lint.failOn must be error, warn, info or none');
  if (!Array.isArray(c.posts.hashtags)) errs.push('posts.hashtags must be an array');
  if (typeof c.posts.maxHashtags !== 'number') errs.push('posts.maxHashtags must be a number');
  if (errs.length) throw new ConfigError(`invalid config: ${errs.join('; ')}`);
}

/**
 * Banned phrase list after adding extras and removing allowed ones.
 * @param {Config} c
 */
export function bannedPhrases(c) {
  const allow = new Set(c.posts.allowPhrases.map((p) => p.toLowerCase()));
  return [...new Set([...c.posts.bannedPhrases, ...c.posts.extraBannedPhrases])].filter((p) => !allow.has(p.toLowerCase()));
}
