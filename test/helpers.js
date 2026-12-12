import { mkdtempSync, cpSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { buildFixtures } from './fixtures/build.js';
import { main } from '../src/cli.js';
import { defaults } from '../src/config.js';

// Tests never touch the network: no token, no color.
delete process.env.GITHUB_TOKEN;
delete process.env.GH_TOKEN;
process.env.NO_COLOR = '1';

let cached = null;
export function fixtures() {
  if (!cached) cached = buildFixtures();
  return cached;
}

/** A throwaway copy of a fixture, for tests that write files. @param {string} src */
export function copyRepo(src) {
  const dir = mkdtempSync(join(tmpdir(), 'wakebook-copy-'));
  cpSync(src, dir, { recursive: true });
  return dir;
}

/**
 * Run the CLI in-process and capture what it prints.
 * @param {string[]} args
 * @param {Partial<import('../src/cli.js').IO>} [io]
 */
export async function cli(args, io = {}) {
  let stdout = '';
  let stderr = '';
  const code = await main(args, {
    out: (s) => { stdout += s.endsWith('\n') ? s : `${s}\n`; },
    err: (s) => { stderr += s.endsWith('\n') ? s : `${s}\n`; },
    isTTY: false,
    readStdin: async () => '',
    confirm: async () => false,
    ...io,
  });
  return { code, stdout, stderr };
}

export function config() {
  return defaults();
}

/**
 * Fake fetch that answers from a route table and records every call.
 * @param {Record<string, (req: { method: string, url: string, body: any }) => { status?: number, json?: any }>} routes
 */
export function fakeFetch(routes) {
  const calls = [];
  /** @type {typeof fetch} */
  const impl = async (url, init = {}) => {
    const method = init.method || 'GET';
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, url: String(url), body });
    const path = String(url).replace(/^https:\/\/api\.github\.com\/repos\/[^/]+\/[^/]+/, '');
    const key = Object.keys(routes).find((k) => {
      const [m, p] = k.split(' ');
      return m === method && (p === path || (p.endsWith('*') && path.startsWith(p.slice(0, -1))));
    });
    const res = key ? routes[key]({ method, url: String(url), body }) : { status: 404 };
    const status = res.status || 200;
    return /** @type {any} */ ({
      ok: status >= 200 && status < 300,
      status,
      json: async () => res.json,
      text: async () => JSON.stringify(res.json || {}),
    });
  };
  return { impl, calls };
}
