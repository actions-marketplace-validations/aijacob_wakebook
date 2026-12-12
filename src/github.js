// GitHub access. Nothing in this file runs unless a token is present (from
// --token, GITHUB_TOKEN or GH_TOKEN). There is no other network traffic.

/**
 * @typedef {object} RepoInfo
 * @property {'github'|'gitlab'|'other'} host
 * @property {string|null} owner
 * @property {string|null} name
 * @property {string|null} url    Web URL without trailing slash.
 */

/**
 * Parse a git remote URL or "owner/name".
 * @param {string|null} remote
 * @returns {RepoInfo|null}
 */
export function parseRemote(remote) {
  if (!remote) return null;
  const s = remote.trim();
  const short = /^([\w.-]+)\/([\w.-]+)$/.exec(s);
  if (short) return { host: 'github', owner: short[1], name: short[2].replace(/\.git$/, ''), url: `https://github.com/${short[1]}/${short[2].replace(/\.git$/, '')}` };
  const m = /^(?:[a-z+]+:\/\/)?(?:[^@/]+@)?([^/:]+)[:/](.+?)(?:\.git)?\/?$/i.exec(s);
  if (!m) return null;
  const hostName = m[1].toLowerCase().replace(/:\d+$/, '');
  const path = m[2].replace(/^\/+/, '');
  const parts = path.split('/');
  if (parts.length < 2) return null;
  const owner = parts.slice(0, -1).join('/');
  const name = parts[parts.length - 1];
  const host = hostName.includes('github') ? 'github' : hostName.includes('gitlab') ? 'gitlab' : 'other';
  return { host, owner, name, url: `https://${hostName}/${owner}/${name}` };
}

/**
 * Compare URL between two refs, or a tag page when there is no start.
 * @param {RepoInfo|null} repo @param {string|null} from @param {string} to
 */
export function compareUrl(repo, from, to) {
  if (!repo || !repo.url) return null;
  if (repo.host === 'github') return from ? `${repo.url}/compare/${from}...${to}` : `${repo.url}/releases/tag/${to}`;
  if (repo.host === 'gitlab') return from ? `${repo.url}/-/compare/${from}...${to}` : `${repo.url}/-/tags/${to}`;
  return null;
}

/** @param {RepoInfo|null} repo @param {string} hash */
export function commitUrl(repo, hash) {
  if (!repo || !repo.url) return null;
  if (repo.host === 'github') return `${repo.url}/commit/${hash}`;
  if (repo.host === 'gitlab') return `${repo.url}/-/commit/${hash}`;
  return null;
}

/** @param {RepoInfo|null} repo @param {number} n */
export function prUrl(repo, n) {
  if (!repo || !repo.url) return null;
  if (repo.host === 'github') return `${repo.url}/pull/${n}`;
  if (repo.host === 'gitlab') return `${repo.url}/-/merge_requests/${n}`;
  return null;
}

/**
 * GitHub handle from a noreply address such as 12345+octocat@users.noreply.github.com.
 * @param {string} email
 */
export function handleFromEmail(email) {
  const m = /^(?:\d+\+)?([A-Za-z0-9-]+)@users\.noreply\.github\.com$/i.exec(email.trim());
  return m ? m[1] : null;
}

/** @param {{ token?: string|null }} opts */
export function resolveToken({ token = null } = {}) {
  return token || process.env.GITHUB_TOKEN || process.env.GH_TOKEN || null;
}

export class GitHubError extends Error {
  /** @param {string} message @param {number} [status] */
  constructor(message, status = 0) {
    super(message);
    this.name = 'GitHubError';
    this.status = status;
  }
}

/**
 * Minimal GitHub REST client.
 * @param {{ token: string, owner: string, name: string, apiUrl?: string, fetchImpl?: typeof fetch }} opts
 */
export function createClient({ token, owner, name, apiUrl = process.env.GITHUB_API_URL || 'https://api.github.com', fetchImpl = globalThis.fetch }) {
  const base = `${apiUrl.replace(/\/$/, '')}/repos/${owner}/${name}`;
  /**
   * @param {string} method @param {string} path @param {unknown} [body]
   * @returns {Promise<any>}
   */
  async function request(method, path, body) {
    const res = await fetchImpl(`${base}${path}`, {
      method,
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${token}`,
        'x-github-api-version': '2022-11-28',
        'user-agent': 'wakebook',
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 404) return null;
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      let msg = text.trim();
      try { msg = JSON.parse(text).message || msg; } catch { /* not JSON */ }
      throw new GitHubError(`GitHub ${method} ${path} returned ${res.status}${msg ? `: ${msg.split('\n')[0].slice(0, 200)}` : ''}`, res.status);
    }
    if (res.status === 204) return null;
    return res.json();
  }
  return {
    request,
    /** @param {number} n */
    getPull: (n) => request('GET', `/pulls/${n}`),
    /** @param {string} sha */
    pullsForCommit: (sha) => request('GET', `/commits/${sha}/pulls`),
    listReleases: () => request('GET', '/releases?per_page=100'),
    /** @param {{ tag_name: string, name: string, body: string }} r */
    createDraftRelease: (r) => request('POST', '/releases', { ...r, draft: true }),
    /** @param {number} id @param {{ body: string, name?: string }} r */
    updateDraftRelease: (id, r) => request('PATCH', `/releases/${id}`, { ...r, draft: true }),
    /** @param {number} issue */
    listComments: (issue) => request('GET', `/issues/${issue}/comments?per_page=100`),
    /** @param {number} issue @param {string} body */
    createComment: (issue, body) => request('POST', `/issues/${issue}/comments`, { body }),
    /** @param {number} id @param {string} body */
    updateComment: (id, body) => request('PATCH', `/issues/comments/${id}`, { body }),
  };
}

/**
 * @typedef {object} PullInfo
 * @property {number} number
 * @property {string} title
 * @property {string} body
 * @property {string[]} labels
 * @property {string|null} author
 * @property {string|null} url
 */

/** @param {any} p @returns {PullInfo} */
function toPull(p) {
  return {
    number: p.number,
    title: p.title || '',
    body: p.body || '',
    labels: (p.labels || []).map((/** @type {any} */ l) => (typeof l === 'string' ? l : l.name)).filter(Boolean),
    author: p.user && p.user.login ? p.user.login : null,
    url: p.html_url || null,
  };
}

/**
 * Fetch PR details for the given numbers, plus PR lookups for commits that
 * carry no PR number (rebase merges). Lookups are capped.
 * @param {ReturnType<typeof createClient>} client
 * @param {number[]} numbers
 * @param {string[]} unmatchedShas
 * @param {{ maxLookups?: number }} [opts]
 * @returns {Promise<{ pulls: Map<number, PullInfo>, bySha: Map<string, number> }>}
 */
export async function fetchPulls(client, numbers, unmatchedShas, { maxLookups = 60 } = {}) {
  /** @type {Map<number, PullInfo>} */
  const pulls = new Map();
  /** @type {Map<string, number>} */
  const bySha = new Map();
  let budget = maxLookups;
  for (const n of [...new Set(numbers)]) {
    if (budget-- <= 0) break;
    const p = await client.getPull(n);
    if (p) pulls.set(n, toPull(p));
  }
  for (const sha of unmatchedShas) {
    if (budget-- <= 0) break;
    const list = await client.pullsForCommit(sha);
    const merged = Array.isArray(list) ? list.find((p) => p.merged_at) || list[0] : null;
    if (merged) {
      bySha.set(sha, merged.number);
      if (!pulls.has(merged.number)) pulls.set(merged.number, toPull(merged));
    }
  }
  return { pulls, bySha };
}

/**
 * Create or update a draft release for a tag. Never publishes and never
 * edits a published release.
 * @param {ReturnType<typeof createClient>} client
 * @param {{ tag: string, name: string, body: string }} r
 * @returns {Promise<{ action: 'created'|'updated'|'skipped-published', url: string|null }>}
 */
export async function upsertDraftRelease(client, { tag, name, body }) {
  const releases = (await client.listReleases()) || [];
  const existing = releases.find((/** @type {any} */ x) => x.tag_name === tag);
  if (existing && !existing.draft) return { action: 'skipped-published', url: existing.html_url || null };
  if (existing) {
    const r = await client.updateDraftRelease(existing.id, { body, name });
    return { action: 'updated', url: r && r.html_url ? r.html_url : existing.html_url || null };
  }
  const r = await client.createDraftRelease({ tag_name: tag, name, body });
  return { action: 'created', url: r && r.html_url ? r.html_url : null };
}

/**
 * Post a PR comment, or edit the earlier one carrying the same marker so
 * comments do not stack.
 * @param {ReturnType<typeof createClient>} client
 * @param {number} issue @param {string} marker @param {string} body
 */
export async function upsertComment(client, issue, marker, body) {
  const full = `${marker}\n${body}`;
  const comments = (await client.listComments(issue)) || [];
  const mine = comments.find((/** @type {any} */ c) => typeof c.body === 'string' && c.body.includes(marker));
  if (mine) {
    await client.updateComment(mine.id, full);
    return 'updated';
  }
  await client.createComment(issue, full);
  return 'created';
}
