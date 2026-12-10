import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error: a plain JS helper shared with the UI checks
import { startFakeGitHub } from './fake-github.mjs';
import { claudeActivity, clearCloudCache } from '../src/main/claudeActivity';
import { GitHubClient } from '../src/main/github';

const NOW = Date.parse('2026-12-10T18:00:00Z');
const at = (min: number) => new Date(NOW - min * 60_000).toISOString();

let dir: string;
let gh: any;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'zgs-claude-'));
  clearCloudCache();
  gh = await startFakeGitHub({
    'Hpatter9/mechs': {
      files: { 'README.md': 'x' },
      extraBranches: {
        'claude/boss-intro': { message: 'Add boss intro\n\nClaude-Session: https://claude.ai/code/session_boss\n', date: at(5) },
        'claude/old-work': { message: 'Old thing', date: at(60 * 24 * 5) },
      },
      pulls: [{ number: 7, title: 'Boss intro', branch: 'claude/boss-intro', draft: true }],
    },
  });
});
afterEach(async () => {
  await gh.close();
  await fs.rm(dir, { recursive: true, force: true });
});

async function session(folderName: string, cwd: string, id: string, recs: object[], mtimeMinAgo: number) {
  const d = path.join(dir, 'home', 'projects', folderName);
  await fs.mkdir(d, { recursive: true });
  const f = path.join(d, `${id}.jsonl`);
  await fs.writeFile(f, recs.map((r) => JSON.stringify({ cwd, gitBranch: 'main', ...r })).join('\n') + '\n');
  const t = new Date(NOW - mtimeMinAgo * 60_000);
  await fs.utimes(f, t, t);
}

describe('claudeActivity', () => {
  it('matches local sessions to folder and GitHub projects, and reads claude/ branches', async () => {
    // A folder project whose remote is the mechs repo, and a clone of it elsewhere.
    const proj = path.join(dir, 'scrapfall');
    const clone = path.join(dir, 'other-clone');
    for (const p of [proj, clone]) {
      await fs.mkdir(path.join(p, '.git'), { recursive: true });
      await fs.writeFile(path.join(p, '.git', 'config'), '[remote "origin"]\n\turl = https://github.com/Hpatter9/mechs.git\n');
    }
    await session('-scrapfall', path.join(proj, 'scripts'), 'a', [
      { type: 'user', timestamp: at(3), message: { content: 'Tune the parry window' } },
      { type: 'assistant', timestamp: at(1), message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'tools/check.sh', description: 'Check scripts' } }] } },
    ], 1);
    await session('-other-clone', clone, 'b', [{ type: 'user', timestamp: at(90), message: { content: 'Old question' } }], 90);
    await session('-unrelated', path.join(dir, 'unrelated'), 'c', [{ type: 'user', timestamp: at(2), message: { content: 'Not ours' } }], 2);

    const client = new GitHubClient('test-token', gh.url);
    const projects = [
      { path: proj, addedAt: '' },
      { path: 'github:hpatter9/mechs', addedAt: '', github: { owner: 'Hpatter9', repo: 'mechs', branch: 'main' } },
    ];
    const r = await claudeActivity(projects, client, { home: path.join(dir, 'home'), now: NOW });

    const folder = r[proj];
    expect(folder.local.map((s) => s.id)).toEqual(['a']);
    expect(folder.local[0]).toMatchObject({ state: 'working', lastAction: 'Check scripts', title: 'Tune the parry window' });
    expect(folder.repo).toBe('Hpatter9/mechs');
    expect(folder.cloud.map((b) => [b.branch, b.state])).toEqual([
      ['claude/boss-intro', 'working'],
      ['claude/old-work', 'idle'],
    ]);
    expect(folder.cloud[0]).toMatchObject({ sessionUrl: 'https://claude.ai/code/session_boss', pr: { number: 7, draft: true }, message: 'Add boss intro' });

    // The GitHub project sees sessions from any clone of its repo, not the unrelated one.
    expect(r['github:hpatter9/mechs'].local.map((s) => s.id).sort()).toEqual(['a', 'b']);
    // Commit details are looked up once per branch, not once per project.
    expect(gh.state.commitLookups).toBe(2);
  });

  it('explains an empty cloud view', async () => {
    const plain = path.join(dir, 'plain');
    await fs.mkdir(plain);
    const r = await claudeActivity([{ path: plain, addedAt: '' }], null, { home: path.join(dir, 'nohome'), now: NOW });
    expect(r[plain]).toMatchObject({ local: [], cloud: [], repo: null });
    expect(r[plain].cloudNote).toMatch(/no GitHub remote/);
  });
});
