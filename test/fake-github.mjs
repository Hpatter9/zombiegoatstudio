// A tiny in-memory stand-in for the GitHub REST endpoints the app uses. Used by the tests and by UI checks.
import { createHash, randomBytes } from 'node:crypto';
import http from 'node:http';

// File values may be strings or Buffers (for images).
const blobSha = (text) => {
  const b = Buffer.isBuffer(text) ? text : Buffer.from(text);
  return createHash('sha1').update(Buffer.concat([Buffer.from(`blob ${b.length}\0`), b])).digest('hex');
};

/**
 * repos: { 'owner/name': { branch: 'main', files: { 'path': 'text' }, private?: bool } }
 * Returns { url, state, commits(fullName), close() }. state.repos[fullName].files is always the head's files.
 */
export async function startFakeGitHub(repos, { token = 'test-token', login = 'hunter' } = {}) {
  const state = { repos: {} };
  const commitsByRepo = {};
  for (const [full, r] of Object.entries(repos)) {
    const sha = randomBytes(20).toString('hex');
    // extraBranches: { 'claude/x': { message, date } } for branches other than the main one; pulls: [{ number, title, branch, draft }]
    state.repos[full] = { branch: r.branch ?? 'main', private: !!r.private, head: sha, files: { ...r.files }, extraBranches: r.extraBranches ?? {}, pulls: r.pulls ?? [] };
    commitsByRepo[full] = [{ sha, message: r.message ?? 'initial', author: r.author, date: r.date ?? '2026-12-01T10:00:00Z', files: { ...r.files } }];
    // history: [{ message, date, author }] older commits shown by the commits list, newest first.
    state.repos[full].history = r.history ?? [];
    state.repos[full].openIssues = r.openIssues ?? 0;
    state.repos[full].description = r.description ?? '';
    // treeFails: the whole-tree (recursive) request fails, as it can for a huge repo.
    state.repos[full].treeFails = !!r.treeFails;
  }
  const trees = {};
  const pending = {};

  const send = (res, status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(body === undefined ? '' : JSON.stringify(body));
  };

  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : {};
    if (req.headers.authorization !== `Bearer ${token}`) return send(res, 401, { message: 'Bad credentials' });
    const url = new URL(req.url, 'http://x');
    const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);

    if (url.pathname === '/user') return send(res, 200, { login });
    if (url.pathname === '/user/repos') {
      return send(
        res,
        200,
        Object.entries(state.repos).map(([full, r]) => ({
          full_name: full,
          name: full.split('/')[1],
          owner: { login: full.split('/')[0] },
          default_branch: r.branch,
          private: r.private,
          html_url: `https://github.com/${full}`,
          pushed_at: '2026-12-10T00:00:00Z',
          description: '',
        })),
      );
    }
    if (parts[0] !== 'repos') return send(res, 404, { message: 'Not Found' });
    const full = `${parts[1]}/${parts[2]}`;
    const key = Object.keys(state.repos).find((k) => k.toLowerCase() === full.toLowerCase());
    const repo = key && state.repos[key];
    if (!repo) return send(res, 404, { message: 'Not Found' });
    const rest = parts.slice(3);
    const commit = (message, files) => {
      const sha = randomBytes(20).toString('hex');
      repo.head = sha;
      repo.files = files;
      commitsByRepo[key].push({ sha, message, date: new Date().toISOString(), files: { ...files } });
      return sha;
    };

    if (rest.length === 0 && req.method === 'GET')
      return send(res, 200, { full_name: key, name: key.split('/')[1], owner: { login: key.split('/')[0] }, default_branch: repo.branch, private: repo.private, html_url: `https://github.com/${key}`, open_issues_count: repo.openIssues, description: repo.description });

    if (rest[0] === 'git' && rest[1] === 'trees' && req.method === 'GET') {
      // A commit sha, or "dir:<commit sha>:<folder>" for a folder inside it.
      const [csha, dirPath] = rest[2].startsWith('dir:') ? [rest[2].split(':')[1], rest[2].split(':').slice(2).join(':')] : [rest[2], ''];
      const c = commitsByRepo[key].find((x) => x.sha === csha);
      if (!c) return send(res, 404, { message: 'Not Found' });
      if (url.searchParams.get('recursive')) {
        state.treeLookups = (state.treeLookups ?? 0) + 1;
        if (repo.treeFails) return send(res, 502, { message: 'Server Error' });
        return send(res, 200, { truncated: false, tree: Object.entries(c.files).map(([p, t]) => ({ path: p, type: 'blob', sha: blobSha(t), size: Buffer.byteLength(t) })) });
      }
      state.folderLookups = (state.folderLookups ?? 0) + 1;
      const prefix = dirPath ? dirPath + '/' : '';
      const seen = new Map();
      for (const [p, t] of Object.entries(c.files)) {
        if (!p.startsWith(prefix)) continue;
        const rest2 = p.slice(prefix.length).split('/');
        if (rest2.length === 1) seen.set(rest2[0], { path: rest2[0], type: 'blob', sha: blobSha(t), size: Buffer.byteLength(t) });
        else if (!seen.has(rest2[0])) seen.set(rest2[0], { path: rest2[0], type: 'tree', sha: `dir:${csha}:${prefix}${rest2[0]}` });
      }
      return send(res, 200, { truncated: false, tree: [...seen.values()] });
    }
    if (rest[0] === 'git' && rest[1] === 'blobs' && req.method === 'GET') {
      const text = Object.values(repo.files).find((t) => blobSha(t) === rest[2]);
      if (text === undefined) return send(res, 404, { message: 'Not Found' });
      return send(res, 200, { encoding: 'base64', content: Buffer.from(text).toString('base64') });
    }
    if (rest[0] === 'commits' && rest.length === 1 && req.method === 'GET') {
      const since = url.searchParams.get('since') ?? '';
      const own = [...commitsByRepo[key]].reverse().map((c) => ({ sha: c.sha, message: c.message, date: c.date ?? new Date().toISOString(), author: c.author ?? 'Hunter' }));
      const all = [...own, ...repo.history.map((h, i) => ({ sha: 'h' + i, ...h }))].filter((c) => !since || c.date >= since);
      return send(res, 200, all.map((c) => ({ sha: c.sha, html_url: `https://github.com/${key}/commit/${c.sha}`, commit: { message: c.message, author: { name: c.author ?? 'Hunter', date: c.date }, committer: { date: c.date } } })));
    }

    if (rest[0] === 'git' && rest[1] === 'matching-refs' && rest[2] === 'heads' && req.method === 'GET') {
      const prefix = rest.slice(3).join('/');
      const all = { [repo.branch]: repo.head, ...Object.fromEntries(Object.keys(repo.extraBranches).map((b) => [b, 'sha-' + b.replace(/\W/g, '-')])) };
      return send(
        res,
        200,
        Object.entries(all)
          .filter(([b]) => b.startsWith(prefix))
          .sort()
          .map(([b, sha]) => ({ ref: `refs/heads/${b}`, object: { sha } })),
      );
    }
    if (rest[0] === 'git' && rest[1] === 'commits' && req.method === 'GET' && rest[2]?.startsWith('sha-')) {
      const b = Object.keys(repo.extraBranches).find((x) => 'sha-' + x.replace(/\W/g, '-') === rest[2]);
      if (!b) return send(res, 404, { message: 'Not Found' });
      state.commitLookups = (state.commitLookups ?? 0) + 1;
      return send(res, 200, { sha: rest[2], message: repo.extraBranches[b].message, committer: { date: repo.extraBranches[b].date } });
    }
    if (rest[0] === 'pulls' && req.method === 'GET') {
      return send(res, 200, repo.pulls.map((p) => ({ number: p.number, title: p.title, html_url: `https://github.com/${key}/pull/${p.number}`, draft: !!p.draft, head: { ref: p.branch } })));
    }
    if (rest[0] === 'git' && rest[1] === 'ref' && rest[2] === 'heads' && req.method === 'GET') {
      const branch = rest.slice(3).join('/');
      if (branch !== repo.branch) return send(res, 404, { message: 'Not Found' });
      return send(res, 200, { object: { sha: repo.head } });
    }
    if (rest[0] === 'contents') {
      const path = rest.slice(1).join('/');
      if (req.method === 'GET') {
        if (!(path in repo.files)) return send(res, 404, { message: 'Not Found' });
        const text = repo.files[path];
        return send(res, 200, { type: 'file', sha: blobSha(text), content: Buffer.from(text).toString('base64') });
      }
      if (req.method === 'PUT') {
        const exists = path in repo.files;
        if (exists && body.sha !== blobSha(repo.files[path])) return send(res, 409, { message: `${path} does not match ${body.sha}` });
        if (!exists && body.sha) return send(res, 422, { message: 'sha wasn\'t supplied' });
        if (exists && !body.sha) return send(res, 422, { message: '"sha" wasn\'t supplied.' });
        const text = Buffer.from(body.content, 'base64').toString('utf8');
        commit(body.message, { ...repo.files, [path]: text });
        return send(res, 200, { content: { sha: blobSha(text) } });
      }
    }
    if (rest[0] === 'git' && rest[1] === 'commits' && req.method === 'GET') {
      const c = commitsByRepo[key].find((x) => x.sha === rest[2]);
      if (!c) return send(res, 404, { message: 'Not Found' });
      const treeSha = 'tree-' + c.sha;
      trees[treeSha] = c.files;
      return send(res, 200, { sha: c.sha, tree: { sha: treeSha } });
    }
    if (rest[0] === 'git' && rest[1] === 'trees' && req.method === 'POST') {
      const files = { ...trees[body.base_tree] };
      for (const t of body.tree) files[t.path] = t.content;
      const sha = 'tree-' + randomBytes(8).toString('hex');
      trees[sha] = files;
      return send(res, 201, { sha });
    }
    if (rest[0] === 'git' && rest[1] === 'commits' && req.method === 'POST') {
      const sha = randomBytes(20).toString('hex');
      pending[sha] = { parent: body.parents[0], message: body.message, files: trees[body.tree] };
      return send(res, 201, { sha });
    }
    if (rest[0] === 'git' && rest[1] === 'refs' && rest[2] === 'heads' && req.method === 'PATCH') {
      const p = pending[body.sha];
      if (!p || p.parent !== repo.head) return send(res, 422, { message: 'Update is not a fast forward' });
      repo.head = body.sha;
      repo.files = p.files;
      commitsByRepo[key].push({ sha: body.sha, message: p.message, date: new Date().toISOString(), files: { ...p.files } });
      return send(res, 200, { object: { sha: body.sha } });
    }
    return send(res, 404, { message: 'Not Found' });
  });

  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}`,
    state,
    commits: (full) => commitsByRepo[full],
    close: () => new Promise((r) => server.close(r)),
  };
}
