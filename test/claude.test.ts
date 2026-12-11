import { describe, expect, it } from 'vitest';
import { cloudState, githubRemote, sessionLink } from '../src/shared/claude';

const NOW = Date.parse('2026-12-10T18:00:00Z');
const at = (min: number) => new Date(NOW - min * 60_000).toISOString();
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
});
