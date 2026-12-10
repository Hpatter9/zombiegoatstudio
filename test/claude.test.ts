import { describe, expect, it } from 'vitest';
import { cloudState, describeTool, githubRemote, insideFolder, parseSession, sessionLink } from '../src/shared/claude';

const NOW = Date.parse('2026-12-10T18:00:00Z');
const at = (min: number) => new Date(NOW - min * 60_000).toISOString();
const jl = (...recs: object[]) => recs.map((r) => JSON.stringify(r)).join('\n') + '\n';

const base = { cwd: 'C:\\Users\\hunter\\games\\scrapfall', gitBranch: 'main', sessionId: 's1' };

describe('parseSession', () => {
  it('is working while the last thing was a tool call, recently', () => {
    const log = jl(
      { type: 'user', ...base, timestamp: at(10), message: { role: 'user', content: 'Add a boss intro' } },
      { type: 'assistant', ...base, timestamp: at(2), message: { content: [{ type: 'text', text: 'Looking at the boss.' }, { type: 'tool_use', name: 'Edit', input: { file_path: 'C:\\Users\\hunter\\games\\scrapfall\\scripts\\mission\\boss.gd' } }] } },
    );
    const s = parseSession('s1', log, log, NOW - 2 * 60_000, NOW)!;
    expect(s).toMatchObject({ state: 'working', title: 'Add a boss intro', lastAction: 'Editing mission/boss.gd', lastPrompt: 'Add a boss intro', branch: 'main', cwd: base.cwd });
  });

  it('is waiting once the turn ended', () => {
    const log = jl(
      { type: 'user', ...base, timestamp: at(30), message: { role: 'user', content: 'Fix the gate' } },
      { type: 'assistant', ...base, timestamp: at(1), message: { content: [{ type: 'text', text: 'Fixed. Tests pass.' }] } },
      { type: 'system', subtype: 'stop_hook_summary', ...base, timestamp: at(1) },
    );
    expect(parseSession('s1', log, log, NOW - 60_000, NOW)).toMatchObject({ state: 'waiting', lastAction: 'Fixed. Tests pass.' });
  });

  it('stops being working when the log goes quiet, and idle after a day', () => {
    const log = jl(
      { type: 'user', ...base, timestamp: at(30), message: { role: 'user', content: 'x' } },
      { type: 'assistant', ...base, timestamp: at(20), message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'npm test', description: 'Run tests' } }] } },
    );
    expect(parseSession('s1', log, log, NOW - 20 * 60_000, NOW)?.state).toBe('waiting');
    expect(parseSession('s1', log, log, NOW - 2 * 24 * 3600_000, NOW + 2 * 24 * 3600_000)?.state).toBe('idle');
  });

  it('prefers a custom title, skips tool results and harness messages, and ignores subagents', () => {
    const log = jl(
      { type: 'user', ...base, timestamp: at(9), message: { content: '<command-name>/clear</command-name>' } },
      { type: 'user', ...base, timestamp: at(8), message: { content: 'Build the hangar UI' } },
      { type: 'custom-title', customTitle: 'Hangar UI' },
      { type: 'user', ...base, timestamp: at(7), message: { content: [{ type: 'tool_result', content: 'ok' }] } },
      { type: 'assistant', ...base, isSidechain: true, timestamp: at(6), message: { content: [{ type: 'text', text: 'subagent chatter' }] } },
    );
    const s = parseSession('s1', log, log, NOW - 6 * 60_000, NOW)!;
    expect(s.title).toBe('Hangar UI');
    expect(s.lastPrompt).toBe('Build the hangar UI');
    expect(s.lastAction).toBeNull();
  });

  it('copes with cut-off lines at the edges of a partial read', () => {
    const log = jl({ type: 'user', ...base, timestamp: at(5), message: { content: 'hello' } });
    expect(parseSession('s1', log + '{"type":"assis', '"}\n' + log, NOW, NOW)?.title).toBe('hello');
    expect(parseSession('s1', 'garbage', 'garbage', NOW, NOW)).toBeNull();
  });
});

describe('describeTool', () => {
  it('says what a tool call does in a few words', () => {
    expect(describeTool('Bash', { command: 'npm run build' })).toBe('Running npm run build');
    expect(describeTool('Read', { file_path: '/a/b/c.ts' })).toBe('Reading b/c.ts');
    expect(describeTool('mcp__github__create_pr', {})).toBe('Using create_pr');
  });
});

describe('cloud helpers', () => {
  it('finds the session link in a commit message', () => {
    expect(sessionLink('Fix\n\nCo-Authored-By: x\nClaude-Session: https://claude.ai/code/session_abc\n')).toBe('https://claude.ai/code/session_abc');
    expect(sessionLink('Plain commit')).toBeNull();
  });
  it('rates a branch by its last push', () => {
    expect(cloudState(at(5), NOW)).toBe('working');
    expect(cloudState(at(120), NOW)).toBe('waiting');
    expect(cloudState(at(60 * 30), NOW)).toBe('idle');
  });
  it('reads the GitHub remote from a git config', () => {
    const cfg = '[core]\n\tbare = false\n[remote "upstream"]\n\turl = https://gitlab.com/x/y.git\n[remote "origin"]\n\turl = git@github.com:Hpatter9/Zombiegoat-studios-mechs.git\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n';
    expect(githubRemote(cfg)).toEqual({ owner: 'Hpatter9', repo: 'Zombiegoat-studios-mechs' });
    expect(githubRemote('[remote "origin"]\r\n\turl = https://github.com/Hpatter9/chronos-godot\r\n')).toEqual({ owner: 'Hpatter9', repo: 'chronos-godot' });
    expect(githubRemote('[core]\n')).toBeNull();
  });
  it('matches folders, without case on Windows', () => {
    expect(insideFolder('C:\\Users\\H\\Games\\Mech\\scripts', 'c:\\users\\h\\games\\mech')).toBe(true);
    expect(insideFolder('/home/u/mech2', '/home/u/mech')).toBe(false);
    expect(insideFolder('/home/u/mech', '/home/u/mech/')).toBe(true);
  });
});
