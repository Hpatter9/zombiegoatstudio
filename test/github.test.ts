import { afterEach, beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error: a plain JS helper shared with the UI checks
import { startFakeGitHub } from './fake-github.mjs';
import { GitHubClient, parseRepoRef } from '../src/main/github';
import { GitHubSource } from '../src/main/source';
import { applyEditTo, readFilesFrom } from '../src/main/projectFiles';
import { readSummaryFrom } from '../src/main/project';

const BACKLOG = '# Backlog\r\n\r\n## Now\r\n\r\n- [ ] T-001 Playtest #playtest\r\n\r\n## Next\r\n\r\n## Later\r\n';
const STATUS = '# Status\n\nLast updated: 2026-12-10\n\n## Now\n\n- First playable done\n\n## Next\n\n## Blocked\n\n- None\n';

let gh: any;
let client: GitHubClient;
const ref = { owner: 'Hpatter9', repo: 'mechs', branch: 'main' };

beforeEach(async () => {
  gh = await startFakeGitHub({
    'Hpatter9/mechs': {
      files: {
        'README.md': '# SCRAPFALL\n',
        '.studio/project.json': JSON.stringify({ id: 'scrapfall', name: 'SCRAPFALL', color: '#d9b44a' }),
        '.studio/STATUS.md': STATUS,
        '.studio/BACKLOG.md': BACKLOG,
        '.studio/LOG.md': '# Log\n\n## 2026-12-10 — Launch\n- x\n',
      },
    },
    'Hpatter9/empty': { files: { 'README.md': 'hi\n' } },
  });
  client = new GitHubClient('test-token', gh.url);
});
afterEach(async () => {
  await gh.close();
});

describe('GitHub projects', () => {
  it('reads a home card from a repo', async () => {
    const s = await readSummaryFrom(new GitHubSource(ref, client), 'mechs');
    expect(s).toMatchObject({
      path: 'github:hpatter9/mechs',
      found: true,
      problems: [],
      nowLine: 'First playable done',
      blocked: null,
      nextTask: { id: 'T-001', title: 'Playtest' },
      tasks: { open: 1, done: 0, review: 0, now: 1 },
      lastLogDate: '2026-12-10',
    });
    expect(s.project?.name).toBe('SCRAPFALL');
  });

  it('reports a repo it cannot see instead of throwing', async () => {
    const s = await readSummaryFrom(new GitHubSource({ owner: 'x', repo: 'gone', branch: 'main' }, client), 'gone');
    expect(s.found).toBe(false);
    expect(s.problems[0]).toMatch(/Can't see x\/gone/);
  });

  it('ticks a task as one commit that changes one line', async () => {
    const src = new GitHubSource(ref, client);
    const r = await applyEditTo(src, { kind: 'setDone', id: 'T-001', done: true }, '2026-12-10');
    expect(r.ok).toBe(true);
    expect(gh.state.repos['Hpatter9/mechs'].files['.studio/BACKLOG.md']).toBe(BACKLOG.replace('- [ ] T-001', '- [x] T-001'));
    const commits = gh.commits('Hpatter9/mechs');
    expect(commits.length).toBe(2);
    expect(commits[1].message).toBe('Studio: tick T-001');
    expect(r.files.backlog).toContain('- [x] T-001');
  });

  it('redoes an edit on top of a change someone pushed meanwhile', async () => {
    const src = new GitHubSource(ref, client);
    await readFilesFrom(src); // fills the cache with the old text
    // Someone else edits the backlog on GitHub.
    const repo = gh.state.repos['Hpatter9/mechs'];
    repo.files = { ...repo.files, '.studio/BACKLOG.md': BACKLOG.replace('## Next\r\n\r\n', '## Next\r\n\r\n- [ ] T-002 Pushed elsewhere\r\n') };
    repo.head = 'moved';
    gh.commits('Hpatter9/mechs').push({ sha: 'moved', message: 'elsewhere', files: { ...repo.files } });
    const r = await applyEditTo(src, { kind: 'addTask', group: 'Later', title: 'Co-op' }, '2026-12-10');
    expect(r.ok).toBe(true);
    const text = repo.files['.studio/BACKLOG.md'];
    expect(text).toContain('- [ ] T-002 Pushed elsewhere\r\n');
    expect(text).toContain('- [ ] T-003 Co-op\r\n');
  });

  it('refuses to save CLAUDE.md over a newer version', async () => {
    const src = new GitHubSource(ref, client);
    const r = await applyEditTo(src, { kind: 'writeBrief', base: 'old text', text: 'mine' }, '2026-12-10');
    expect(r.ok).toBe(false);
  });

  it('adds missing Studio files in a single commit, leaving existing ones alone', async () => {
    const src = new GitHubSource({ owner: 'Hpatter9', repo: 'empty', branch: 'main' }, client);
    const added = await src.createMissing({ 'README.md': 'NOPE', '.studio/STATUS.md': 'status', '.studio/LOG.md': 'log' }, 'Add Studio files');
    expect(added.sort()).toEqual(['.studio/LOG.md', '.studio/STATUS.md']);
    const repo = gh.state.repos['Hpatter9/empty'];
    expect(repo.files['README.md']).toBe('hi\n');
    expect(gh.commits('Hpatter9/empty').map((c: any) => c.message)).toEqual(['initial', 'Add Studio files']);
    expect(await src.read('.studio/STATUS.md')).toBe('status');
  });

  it('lists repos and says who is signed in', async () => {
    expect(await client.login()).toBe('hunter');
    expect((await client.listRepos()).map((r) => r.fullName).sort()).toEqual(['Hpatter9/empty', 'Hpatter9/mechs']);
  });

  it('rejects a bad token in plain words', async () => {
    await expect(new GitHubClient('nope', gh.url).login()).rejects.toThrow(/did not accept the token/);
  });
});

describe('parseRepoRef', () => {
  it('reads the common ways of naming a repo', () => {
    expect(parseRepoRef('Hpatter9/Zombiegoat-studios-mechs')).toEqual({ owner: 'Hpatter9', repo: 'Zombiegoat-studios-mechs' });
    expect(parseRepoRef('https://github.com/Hpatter9/chronos-godot/')).toEqual({ owner: 'Hpatter9', repo: 'chronos-godot' });
    expect(parseRepoRef('git@github.com:Hpatter9/legends-of-the-fall.git')).toEqual({ owner: 'Hpatter9', repo: 'legends-of-the-fall' });
    expect(parseRepoRef('not a repo')).toBeNull();
  });
});
