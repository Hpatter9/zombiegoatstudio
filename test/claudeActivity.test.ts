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

describe('claudeActivity', () => {
  it('reads claude/ branches for folder and GitHub projects', async () => {
    // A folder project whose remote is the mechs repo.
    const proj = path.join(dir, 'scrapfall');
    await fs.mkdir(path.join(proj, '.git'), { recursive: true });
    await fs.writeFile(path.join(proj, '.git', 'config'), '[remote "origin"]\n\turl = https://github.com/Hpatter9/mechs.git\n');
    const client = new GitHubClient('test-token', gh.url);
    const projects = [
      { path: proj, addedAt: '' },
      { path: 'github:hpatter9/mechs', addedAt: '', github: { owner: 'Hpatter9', repo: 'mechs', branch: 'main' } },
    ];
    const r = await claudeActivity(projects, client, { now: NOW });

    const folder = r[proj];
    expect(folder.repo).toBe('Hpatter9/mechs');
    expect(folder.cloud.map((b) => [b.branch, b.state])).toEqual([
      ['claude/boss-intro', 'working'],
      ['claude/old-work', 'idle'],
    ]);
    expect(folder.cloud[0]).toMatchObject({ sessionUrl: 'https://claude.ai/code/session_boss', pr: { number: 7, draft: true }, message: 'Add boss intro' });

    expect(r['github:hpatter9/mechs'].cloud.map((b) => b.branch)).toEqual(['claude/boss-intro', 'claude/old-work']);
    expect(r[proj]).not.toHaveProperty('local');
    // Commit details are looked up once per branch, not once per project.
    expect(gh.state.commitLookups).toBe(2);
  });

  it('explains an empty cloud view', async () => {
    const plain = path.join(dir, 'plain');
    await fs.mkdir(plain);
    const r = await claudeActivity([{ path: plain, addedAt: '' }], null, { now: NOW });
    expect(r[plain]).toMatchObject({ cloud: [], repo: null });
    expect(r[plain].cloudNote).toMatch(/no GitHub remote/);
  });
});
